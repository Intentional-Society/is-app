// Buttondown sync, behind the daily cron, the admin "Sync now" buttons and the
// inline per-profile hooks. See docs/design-buttondown.md ("Daily reconciler",
// "Write policy").
//
// runButtondownSync only diffs: it brings each subscriber's managed tags into
// line with the member's programs and leaves every other tag alone.
// runFirstProfileSaveSync is the one full overwrite, at first profile save.

import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import {
  ButtondownApiError,
  type ButtondownClient,
  type ButtondownSubscriber,
  type CreateSubscriberInput,
  isDryRunOutcome,
  isReservedTestEmail,
  type UpdateSubscriberInput,
} from "./buttondown";
import { isCurrentMembership } from "./conditions";
import { db } from "./db";
import { authUsers, profilePrograms, profiles, programs } from "./schema";

// The display name, verbatim, to mirror into `metadata.name` (design doc → "The
// invariant"). Undefined for a blank name, so callers skip the write rather
// than blank an existing name.
const desiredMetadataName = (displayName: string | null | undefined): string | undefined =>
  displayName && displayName.trim().length > 0 ? displayName : undefined;

// A new subscriber: the managed tags plus the app's markers, and the name.
const newSubscriber = (email: string, tags: string[], name: string | undefined): CreateSubscriberInput => ({
  email_address: email,
  tags: [...tags, "isweb-member", "new"],
  ...(name ? { metadata: { name } } : {}),
});

const recordSubscriberId = async (profileId: string, subscriberId: string): Promise<void> => {
  await db.update(profiles).set({ buttondownSubscriberId: subscriberId }).where(eq(profiles.id, profileId));
};

type Desired = { tags: string[]; slugs: string[] };
const NOTHING_DESIRED: Desired = { tags: [], slugs: [] };

/**
 * Runs from PUT /me on a profile's first save:
 *   - Missing subscriber → create with [...program_tags, "isweb-member", "new"].
 *   - Unsubscribed → no write; raise an alert.
 *   - Already tagged `isweb-member` → no-op, so tags humans set since the app
 *     last wrote survive.
 *   - Otherwise → overwrite with [...program_tags, "isweb-member", "returning"],
 *     clearing legacy markers like `active`.
 *
 * Callers swallow failures so the profile save succeeds; the cron catches up.
 */
export const runFirstProfileSaveSync = async (params: {
  profileId: string;
  email: string;
  client: ButtondownClient;
  raiseUnsubscribeAlert?: (alert: UnsubscribeAlert) => void;
}): Promise<void> => {
  const { profileId, email, client } = params;

  // Test users on reserved TLDs are dropped before any client call.
  if (isReservedTestEmail(email)) return;

  const [profileRow] = await db
    .select({ hidden: profiles.hidden, displayName: profiles.displayName })
    .from(profiles)
    .where(eq(profiles.id, profileId));
  const name = desiredMetadataName(profileRow?.displayName);
  const desired = groupByProfile(await loadCurrentTaggedMemberships([profileId])).get(profileId) ?? NOTHING_DESIRED;

  const subscriber = await client.getSubscriber(email);

  if (!subscriber) {
    // Hidden profiles never get a subscriber created for them.
    if (profileRow?.hidden) return;
    const result = await client.createSubscriber(newSubscriber(email, desired.tags, name));
    if (!isDryRunOutcome(result)) await recordSubscriberId(profileId, result.id);
    return;
  }

  // Recorded even on the no-op paths, so later runs look up by id.
  await recordSubscriberId(profileId, subscriber.id);

  if (subscriber.type === "unsubscribed") {
    // Holding no tagged program, there's nothing to alert on.
    if (desired.slugs.length === 0) return;
    params.raiseUnsubscribeAlert?.({
      profileId,
      email,
      programSlugsHeld: desired.slugs,
      buttondownTagsOnSubscriber: subscriber.tags,
    });
    return;
  }

  // Name drift is left to the cron, as tag drift is.
  if (subscriber.tags.includes("isweb-member")) return;

  // The name merges into existing metadata so other keys survive.
  await client.updateSubscriber(subscriber.id, {
    tags: [...desired.tags, "isweb-member", "returning"],
    ...(name ? { metadata: { ...subscriber.metadata, name } } : {}),
  });
};

// Lets Axiom alerts tell a Buttondown outage (server) from a bad key (auth) or
// throttling (rate-limit). Alerts should still react to `other`.
export type SyncErrorKind = "auth" | "rate-limit" | "not-found" | "server" | "other";

export const classifyError = (err: unknown): SyncErrorKind => {
  if (err instanceof ButtondownApiError) {
    if (err.status === 401 || err.status === 403) return "auth";
    if (err.status === 429) return "rate-limit";
    if (err.status === 404) return "not-found";
    if (err.status >= 500) return "server";
  }
  return "other";
};

// The events a sync run emits, before the emitter stamps its runId.
type SyncEvent =
  | ({ action: "summary" } & Omit<SyncRunSummary, "runId">)
  | { action: "subscriber-created"; profileId: string; subscriberId: string | null; dryRun: boolean }
  | {
      action: "tags-updated";
      profileId: string;
      subscriberId: string;
      added: string[];
      removed: string[];
      dryRun: boolean;
    }
  | { action: "email-updated"; profileId: string; subscriberId: string; from: string; to: string; dryRun: boolean }
  // `from` is null when the subscriber carried no metadata.name before.
  | {
      action: "name-updated";
      profileId: string;
      subscriberId: string;
      from: string | null;
      to: string;
      dryRun: boolean;
    }
  | { action: "unsubscribe-alert"; profileId: string; email: string; programSlugsHeld: string[] }
  | { action: "skipped-unsubscribed-resolved"; profileId: string }
  | { action: "skipped-missing-email"; profileId: string }
  | { action: "skipped-already-current"; profileId: string; subscriberId: string }
  | { action: "skipped-hidden-create"; profileId: string }
  | { action: "skipped-unsaved-create"; profileId: string }
  | { action: "skipped-reserved-email"; profileId: string; email: string }
  | { action: "error"; profileId: string; message: string; errorKind: SyncErrorKind };

export type SyncLogEvent = SyncEvent & { runId: string };

export type SyncLogger = (event: SyncLogEvent) => void;

export type UnsubscribeAlert = {
  profileId: string;
  email: string;
  programSlugsHeld: string[];
  buttondownTagsOnSubscriber: string[];
};

export type SyncRunSummary = {
  runId: string;
  write: boolean;
  scanned: number;
  created: number;
  tagsUpdated: number;
  emailUpdated: number;
  nameUpdated: number;
  unchanged: number;
  unsubscribeAlerts: number;
  // Unsubscribed, but holding no tagged program: no alert.
  unsubscribedResolved: number;
  missingProfileEmail: number;
  // Creates withheld for hidden or unsaved profiles. Tags still sync for those
  // that already have a subscriber.
  skippedHiddenCreate: number;
  skippedUnsavedCreate: number;
  // Reserved-TLD test emails. Nonzero in prod means a test user reached prod.
  skippedReservedEmail: number;
  errors: number;
  durationMs: number;
};

export type SyncDeps = {
  client: ButtondownClient;
  runId: string;
  // Reported in the summary and logs; the client itself enforces the gate.
  write: boolean;
  // Omit for the broad sweep.
  scopeProfileIds?: string[];
  log?: SyncLogger;
  raiseUnsubscribeAlert?: (alert: UnsubscribeAlert) => void;
};

type ProfileRow = {
  profileId: string;
  email: string | null;
  buttondownSubscriberId: string | null;
  // App-only profiles: test accounts and scrubbed members.
  hidden: boolean;
  // lastUpdatedProfile IS NOT NULL.
  saved: boolean;
  displayName: string | null;
};

type ProfileMembership = { profileId: string; programSlug: string; buttondownTag: string };

// Every tag some program manages: the tags the sync has authority over.
const buildManagedUniverse = async (): Promise<Set<string>> => {
  const tagged = await db
    .select({ buttondownTag: programs.buttondownTag })
    .from(programs)
    .where(isNotNull(programs.buttondownTag));
  return new Set(tagged.map((t) => t.buttondownTag as string).filter(Boolean));
};

// Current memberships in non-archived, tagged programs.
const loadCurrentTaggedMemberships = async (scopeProfileIds?: string[]): Promise<ProfileMembership[]> => {
  if (scopeProfileIds?.length === 0) return [];
  const rows = await db
    .select({ profileId: profilePrograms.profileId, programSlug: programs.slug, buttondownTag: programs.buttondownTag })
    .from(profilePrograms)
    .innerJoin(programs, eq(programs.id, profilePrograms.programId))
    .where(
      and(
        isCurrentMembership,
        isNull(programs.archivedAt),
        isNotNull(programs.buttondownTag),
        scopeProfileIds ? inArray(profilePrograms.profileId, scopeProfileIds) : undefined,
      ),
    );
  return (rows as ProfileMembership[]).filter((m) => m.buttondownTag);
};

// Each profile's desired managed tags and held program slugs, deduplicated.
const groupByProfile = (memberships: ProfileMembership[]): Map<string, Desired> => {
  const byProfile = new Map<string, Desired>();
  for (const m of memberships) {
    const entry = byProfile.get(m.profileId) ?? { tags: [], slugs: [] };
    if (!entry.tags.includes(m.buttondownTag)) entry.tags.push(m.buttondownTag);
    if (!entry.slugs.includes(m.programSlug)) entry.slugs.push(m.programSlug);
    byProfile.set(m.profileId, entry);
  }
  return byProfile;
};

// Saved or not: CSV-imported members linked to existing subscribers can change
// programs before they ever save, and their tags must follow. `saved` gates
// create only.
const loadEligibleProfiles = async (scopeProfileIds?: string[]): Promise<ProfileRow[]> => {
  if (scopeProfileIds?.length === 0) return [];
  return db
    .select({
      profileId: profiles.id,
      email: authUsers.email,
      buttondownSubscriberId: profiles.buttondownSubscriberId,
      hidden: profiles.hidden,
      saved: sql<boolean>`${profiles.lastUpdatedProfile} IS NOT NULL`,
      displayName: profiles.displayName,
    })
    .from(profiles)
    .innerJoin(authUsers, eq(authUsers.id, profiles.id))
    .where(scopeProfileIds ? inArray(profiles.id, scopeProfileIds) : undefined);
};

// Unmanaged tags are kept; managed tags follow `desired`.
const reconcileTags = (currentTags: string[], desired: string[], managedUniverse: Set<string>) => {
  const finalTags = [
    ...new Set([...currentTags.filter((t) => !managedUniverse.has(t) || desired.includes(t)), ...desired]),
  ];
  const added = finalTags.filter((t) => !currentTags.includes(t));
  const removed = currentTags.filter((t) => !finalTags.includes(t));
  return { finalTags, added, removed, changed: added.length > 0 || removed.length > 0 };
};

// Finds a profile's subscriber by stored id (stable across email changes), then
// by email. A broad run lists the whole audience once and indexes it; a scoped
// run makes one or two GETs instead.
export type SubscriberLookup = (profile: {
  email: string | null;
  buttondownSubscriberId: string | null;
}) => Promise<ButtondownSubscriber | null>;

export const buildSubscriberLookup = async (
  client: ButtondownClient,
  scope: string[] | undefined,
): Promise<SubscriberLookup> => {
  if (scope) {
    return async (profile) => {
      if (!profile.email) return null;
      const byId = profile.buttondownSubscriberId ? await client.getSubscriber(profile.buttondownSubscriberId) : null;
      return byId ?? (await client.getSubscriber(profile.email));
    };
  }

  const all = await client.listSubscribers();
  const byId = new Map(all.map((sub) => [sub.id, sub]));
  const byEmail = new Map(all.map((sub) => [sub.email_address.toLowerCase(), sub]));
  return async (profile) => {
    const found = profile.buttondownSubscriberId ? byId.get(profile.buttondownSubscriberId) : undefined;
    if (found) return found;
    return profile.email ? (byEmail.get(profile.email.toLowerCase()) ?? null) : null;
  };
};

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

export const runButtondownSync = async (deps: SyncDeps): Promise<SyncRunSummary> => {
  const { client, runId, write } = deps;
  const emit = (event: SyncEvent) => deps.log?.({ ...event, runId });
  const startedAt = Date.now();

  const summary: SyncRunSummary = {
    runId,
    write,
    scanned: 0,
    created: 0,
    tagsUpdated: 0,
    emailUpdated: 0,
    nameUpdated: 0,
    unchanged: 0,
    unsubscribeAlerts: 0,
    unsubscribedResolved: 0,
    missingProfileEmail: 0,
    skippedHiddenCreate: 0,
    skippedUnsavedCreate: 0,
    skippedReservedEmail: 0,
    errors: 0,
    durationMs: 0,
  };
  const fail = (profileId: string, err: unknown) => {
    summary.errors++;
    emit({ action: "error", profileId, message: errorMessage(err), errorKind: classifyError(err) });
  };
  const finish = () => {
    summary.durationMs = Date.now() - startedAt;
    emit({ action: "summary", ...summary });
    return summary;
  };

  const [managedUniverse, profileRows, memberships] = await Promise.all([
    buildManagedUniverse(),
    loadEligibleProfiles(deps.scopeProfileIds),
    loadCurrentTaggedMemberships(deps.scopeProfileIds),
  ]);
  const desiredByProfile = groupByProfile(memberships);

  // Without the audience list, every "subscriber missing" would mass-create, so
  // the run stops here.
  let lookup: SubscriberLookup;
  try {
    lookup = await buildSubscriberLookup(client, deps.scopeProfileIds);
  } catch (err) {
    fail("(audience-preload)", err);
    return finish();
  }

  const syncOne = async (profile: ProfileRow): Promise<void> => {
    const { profileId, email } = profile;
    const desired = desiredByProfile.get(profileId) ?? NOTHING_DESIRED;

    if (!email) {
      summary.missingProfileEmail++;
      emit({ action: "skipped-missing-email", profileId });
      return;
    }
    // The client refuses these too; skipping here counts them instead of erroring.
    if (isReservedTestEmail(email)) {
      summary.skippedReservedEmail++;
      emit({ action: "skipped-reserved-email", profileId, email });
      return;
    }
    const name = desiredMetadataName(profile.displayName);
    const subscriber = await lookup(profile);

    if (!subscriber) {
      if (profile.hidden) {
        summary.skippedHiddenCreate++;
        emit({ action: "skipped-hidden-create", profileId });
        return;
      }
      // The first-save hook creates these, with the new/returning marker only it
      // may write.
      if (!profile.saved) {
        summary.skippedUnsavedCreate++;
        emit({ action: "skipped-unsaved-create", profileId });
        return;
      }
      // Catch-up, for when the first-save hook failed.
      const result = await client.createSubscriber(newSubscriber(email, desired.tags, name));
      summary.created++;
      const dryRun = isDryRunOutcome(result);
      if (!dryRun) await recordSubscriberId(profileId, result.id);
      emit({ action: "subscriber-created", profileId, subscriberId: dryRun ? null : result.id, dryRun });
      return;
    }

    if (profile.buttondownSubscriberId !== subscriber.id) await recordSubscriberId(profileId, subscriber.id);
    const subscriberId = subscriber.id;

    if (subscriber.type === "unsubscribed") {
      if (desired.slugs.length === 0) {
        summary.unsubscribedResolved++;
        emit({ action: "skipped-unsubscribed-resolved", profileId });
        return;
      }
      summary.unsubscribeAlerts++;
      deps.raiseUnsubscribeAlert?.({
        profileId,
        email,
        programSlugsHeld: desired.slugs,
        buttondownTagsOnSubscriber: subscriber.tags,
      });
      emit({ action: "unsubscribe-alert", profileId, email, programSlugsHeld: desired.slugs });
      return;
    }

    const { finalTags, added, removed, changed } = reconcileTags(subscriber.tags, desired.tags, managedUniverse);
    const emailMismatch = subscriber.email_address.toLowerCase() !== email.toLowerCase();
    // PATCH replaces the whole metadata blob, so spread the existing keys.
    const metadataPatch =
      name !== undefined && subscriber.metadata?.name !== name ? { ...subscriber.metadata, name } : undefined;

    if (!changed && !emailMismatch && !metadataPatch) {
      summary.unchanged++;
      emit({ action: "skipped-already-current", profileId, subscriberId });
      return;
    }

    const patch: UpdateSubscriberInput = {};
    if (changed) patch.tags = finalTags;
    if (emailMismatch) patch.email_address = email;
    if (metadataPatch) patch.metadata = metadataPatch;
    const dryRun = isDryRunOutcome(await client.updateSubscriber(subscriberId, patch));

    if (changed) {
      summary.tagsUpdated++;
      emit({ action: "tags-updated", profileId, subscriberId, added, removed, dryRun });
    }
    if (emailMismatch) {
      summary.emailUpdated++;
      emit({ action: "email-updated", profileId, subscriberId, from: subscriber.email_address, to: email, dryRun });
    }
    if (metadataPatch) {
      summary.nameUpdated++;
      const from = subscriber.metadata?.name ?? null;
      emit({ action: "name-updated", profileId, subscriberId, from, to: metadataPatch.name, dryRun });
    }
  };

  for (const profile of profileRows) {
    summary.scanned++;
    try {
      await syncOne(profile);
    } catch (err) {
      fail(profile.profileId, err);
    }
  }
  return finish();
};
