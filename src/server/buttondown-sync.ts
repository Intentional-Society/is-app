// Buttondown sync — the reconciliation logic behind the daily cron, the admin
// "Sync now" buttons and the inline per-profile hooks. See
// docs/design-buttondown.md, particularly the "Daily reconciler" and "Write
// policy" sections.
//
// runButtondownSync is the diff-only path: it brings each member's
// Buttondown subscriber tags into agreement with their program memberships,
// leaving every non-managed tag (human edits, the `isweb-member` / `new` /
// `returning` markers) alone. runFirstProfileSaveSync is the one
// authoritative full-overwrite moment, at first profile save.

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
import { db } from "./db";
import { authUsers, profilePrograms, profiles, programs } from "./schema";

/**
 * The verbatim display name to mirror into Buttondown's
 * `metadata.name` (see docs/design-buttondown.md → "The invariant"),
 * or undefined when the profile has no usable name. We never blank an
 * existing `metadata.name`, so an empty or whitespace-only display
 * name yields undefined and every caller simply skips the name write.
 * The returned value is the stored string untouched — never the slug,
 * never normalized.
 */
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
 * Inline first-profile-save hook. Called from PUT /me when the
 * profile was being saved for the first time (lastUpdatedProfile was
 * NULL before the save). The "one moment" of full-overwrite tag
 * writes — see docs/design-buttondown.md → "Write policy".
 *
 * Behavior per the design:
 *   - Missing subscriber → POST create with [...program_tags, "isweb-member", "new"].
 *   - Unsubscribed → don't write; raise alert.
 *   - Active with `isweb-member` already → no-op (the app has
 *     authoritatively touched this subscriber on a previous run and
 *     overwriting now risks clobbering tags humans set since).
 *   - Active without `isweb-member` → full-overwrite PATCH with
 *     [...program_tags, "isweb-member", "returning"]. Clears any
 *     legacy markers like `active`.
 *
 * Best-effort: callers swallow failures so the profile save itself
 * succeeds. The daily cron picks up any miss.
 */
export const runFirstProfileSaveSync = async (params: {
  profileId: string;
  email: string;
  client: ButtondownClient;
  raiseUnsubscribeAlert?: (alert: UnsubscribeAlert) => void;
}): Promise<void> => {
  const { profileId, email, client } = params;

  // RFC-reserved TLDs (.local, .test, etc.) can never be real email
  // addresses — see isReservedTestEmail. Bail before any client call
  // so test users that somehow reach a prod-keyed runner are silently
  // dropped instead of generating Buttondown 404s.
  if (isReservedTestEmail(email)) return;

  // Hidden profiles never get a Buttondown row spun up on their behalf;
  // tag updates for an existing subscriber still run below.
  const [profileRow] = await db
    .select({ hidden: profiles.hidden, displayName: profiles.displayName })
    .from(profiles)
    .where(eq(profiles.id, profileId));
  const name = desiredMetadataName(profileRow?.displayName);
  const desired = groupByProfile(await loadCurrentTaggedMemberships([profileId])).get(profileId) ?? NOTHING_DESIRED;

  const subscriber = await client.getSubscriber(email);

  if (!subscriber) {
    if (profileRow?.hidden) return;
    const result = await client.createSubscriber(newSubscriber(email, desired.tags, name));
    if (!isDryRunOutcome(result)) await recordSubscriberId(profileId, result.id);
    return;
  }

  // Record the discovered id immediately — every "found subscriber"
  // branch below benefits from future runs using id-based lookup,
  // even the no-op "already has isweb-member" case.
  await recordSubscriberId(profileId, subscriber.id);

  if (subscriber.type === "unsubscribed") {
    // No tagged program held: a resolved case, nothing to alert on.
    if (desired.slugs.length === 0) return;
    params.raiseUnsubscribeAlert?.({
      profileId,
      email,
      programSlugsHeld: desired.slugs,
      buttondownTagsOnSubscriber: subscriber.tags,
    });
    return;
  }

  // Already authoritatively touched by the app on a previous run; don't
  // clobber tags humans have added since. Name drift is left to the cron,
  // as tag drift is.
  if (subscriber.tags.includes("isweb-member")) return;

  // The one authoritative full-overwrite moment also seeds the name, merged
  // into whatever metadata the subscriber already carries so other keys
  // survive.
  await client.updateSubscriber(subscriber.id, {
    tags: [...desired.tags, "isweb-member", "returning"],
    ...(name ? { metadata: { ...subscriber.metadata, name } } : {}),
  });
};

/**
 * Coarse category for a thrown error, attached to `error` events so
 * Axiom alerts can split "Buttondown is having a bad day" (server)
 * from "our key is wrong" (auth) from "we're hammering the API"
 * (rate-limit). Anything we can't classify falls into `other` —
 * downstream alerts should still react to that bucket.
 */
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

/** Structured event the sync emits to the caller's logger. */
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
  // Subscribers whose metadata.name drifted from the member's display
  // name and was repaired (merge-preserving the rest of metadata).
  nameUpdated: number;
  unchanged: number;
  unsubscribeAlerts: number;
  // Unsubscribed, but holding no tagged program: resolved, no alert.
  unsubscribedResolved: number;
  missingProfileEmail: number;
  // Hidden profiles with no existing Buttondown subscriber that the
  // sync would otherwise have created. Tag updates still flow for
  // hidden profiles that already have a subscriber row.
  skippedHiddenCreate: number;
  // Unsaved profiles (lastUpdatedProfile IS NULL — CSV-imported members
  // who haven't saved in the app yet) with no existing Buttondown
  // subscriber. Their first save creates one; tag updates still flow
  // for unsaved profiles that already have a subscriber row.
  skippedUnsavedCreate: number;
  // Profiles whose email ends in an RFC-reserved TLD (.local, .test,
  // .invalid, .example, .localhost). These can't be real members; the
  // sync drops them before any client call. Should normally be 0 — a
  // non-zero count in prod means a test user reached prod somehow.
  skippedReservedEmail: number;
  errors: number;
  // Wall-clock duration of the run, from entry to summary emission.
  // Use for the "is this cron getting slower?" trend in Axiom.
  durationMs: number;
};

export type SyncDeps = {
  client: ButtondownClient;
  runId: string;
  // Whether this run was invoked with write intent. The client itself
  // enforces the gate; we just thread it through to the summary and
  // logs for observability.
  write: boolean;
  // Restrict the reconciler to a specific set of profile ids. Omit
  // for the daily broad sweep; pass for per-member resync paths and
  // for tests that must not touch profiles from other workers.
  scopeProfileIds?: string[];
  log?: SyncLogger;
  raiseUnsubscribeAlert?: (alert: UnsubscribeAlert) => void;
};

type ProfileRow = {
  profileId: string;
  email: string | null;
  buttondownSubscriberId: string | null;
  // Hidden profiles are app-only — test accounts, scrubbed members.
  // The sync suppresses CREATE for them (no new Buttondown row), but
  // still reconciles tags if a subscriber already exists.
  hidden: boolean;
  // lastUpdatedProfile IS NOT NULL. Unsaved profiles get the same
  // no-create treatment as hidden ones.
  saved: boolean;
  // Mirrored verbatim into Buttondown's metadata.name; null when unset.
  displayName: string | null;
};

type ProfileMembership = { profileId: string; programSlug: string; buttondownTag: string };

// Every Buttondown tag some program manages — the tags on a subscriber the
// sync has authority over.
const buildManagedUniverse = async (): Promise<Set<string>> => {
  const tagged = await db
    .select({ buttondownTag: programs.buttondownTag })
    .from(programs)
    .where(isNotNull(programs.buttondownTag));
  return new Set(tagged.map((t) => t.buttondownTag as string));
};

// Current (leftAt IS NULL) memberships in non-archived programs that have a
// buttondownTag, with the tag at hand. `scopeProfileIds` narrows the query,
// so a per-profile run doesn't act outside its caller's intended blast
// radius.
const loadCurrentTaggedMemberships = async (scopeProfileIds?: string[]): Promise<ProfileMembership[]> => {
  if (scopeProfileIds?.length === 0) return [];
  const rows = await db
    .select({ profileId: profilePrograms.profileId, programSlug: programs.slug, buttondownTag: programs.buttondownTag })
    .from(profilePrograms)
    .innerJoin(programs, eq(programs.id, profilePrograms.programId))
    .where(
      and(
        isNull(profilePrograms.leftAt),
        isNull(programs.archivedAt),
        isNotNull(programs.buttondownTag),
        scopeProfileIds ? inArray(profilePrograms.profileId, scopeProfileIds) : undefined,
      ),
    );
  return rows as ProfileMembership[];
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

// Every profile with the email from auth.users, saved or not. Unsaved
// profiles include CSV-imported members whose memberships change in the
// app before they ever save; the cutover bootstrap linked many of them
// to existing subscribers, so their tags must keep following. The
// saved flag gates create only.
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

// The final tag set from the subscriber's current tags and the desired
// managed set: every tag outside our authority is preserved, managed tags
// follow `desired`.
const reconcileTags = (currentTags: string[], desired: string[], managedUniverse: Set<string>) => {
  const finalTags = [
    ...new Set([...currentTags.filter((t) => !managedUniverse.has(t) || desired.includes(t)), ...desired]),
  ];
  const added = finalTags.filter((t) => !currentTags.includes(t));
  const removed = currentTags.filter((t) => !finalTags.includes(t));
  return { finalTags, added, removed, changed: added.length > 0 || removed.length > 0 };
};

/**
 * Resolves a profile's Buttondown subscriber, by stored id first (stable
 * across email changes), then by email. Two strategies:
 *
 *  - Broad reconciler (cron, admin "Sync now"): one listSubscribers call up
 *    front, indexed in memory; per-profile lookups are free. Cheaper than
 *    O(N) per-profile GETs against an audience that is mostly already
 *    correct.
 *  - Scoped (inline join/leave hooks): one or two getSubscriber calls.
 *    Fetching the whole audience to act on a single row would be the wrong
 *    trade.
 */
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

  // If the broad-path listSubscribers fails we can't trust any "subscriber
  // missing" decision (mass-creating would be catastrophic), so the run
  // ends here with an explicit error.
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
    // Reserved-TLD guard: skip before any client call. The client also
    // refuses these at the wire, so this layer is mainly so the summary
    // surfaces "we saw N test users" instead of N thrown errors.
    if (isReservedTestEmail(email)) {
      summary.skippedReservedEmail++;
      emit({ action: "skipped-reserved-email", profileId, email });
      return;
    }
    const name = desiredMetadataName(profile.displayName);
    const subscriber = await lookup(profile);

    if (!subscriber) {
      // Hidden profiles are app-only (test accounts, scrubbed members):
      // don't seed Buttondown with them.
      if (profile.hidden) {
        summary.skippedHiddenCreate++;
        emit({ action: "skipped-hidden-create", profileId });
        return;
      }
      // The inline first-save hook owns creation for unsaved profiles, with
      // the new/returning marker it alone may write.
      if (!profile.saved) {
        summary.skippedUnsavedCreate++;
        emit({ action: "skipped-unsaved-create", profileId });
        return;
      }
      // Catch-up create, for when the inline first-save hook failed.
      const result = await client.createSubscriber(newSubscriber(email, desired.tags, name));
      summary.created++;
      const dryRun = isDryRunOutcome(result);
      if (!dryRun) await recordSubscriberId(profileId, result.id);
      emit({ action: "subscriber-created", profileId, subscriberId: dryRun ? null : result.id, dryRun });
      return;
    }

    // Record the id if we didn't have it. Always safe; the column is just a
    // lookup hint.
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
    // Repair a drifted metadata.name, never blank one. The merge spreads the
    // existing metadata so the write preserves every other key
    // (read-modify-write, whole-blob PATCH).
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
