import { and, asc, desc, eq, type InferSelectModel, inArray, isNotNull, ne, type SQLWrapper, sql } from "drizzle-orm";
import type { PgTransaction } from "drizzle-orm/pg-core";

import { HINTS_PER_INVITE_LIMIT } from "@/lib/invite-limits";
import { isRelationValue, type RelationValue } from "@/lib/relation-value";

import { isUuid } from "./auth-middleware";
import { attachAvatarUrls } from "./avatars";
import { db } from "./db";
import { inviteHints, profiles, relations } from "./schema";

const personColumns = { id: profiles.id, displayName: profiles.displayName, slug: profiles.slug };
type Person = { id: string; displayName: string | null; slug: string | null };

// Soft-hide is enforced here: the "addedYou" reason carries no value
// field, even though the source row has one. The client cannot leak
// what it never sees.
export type RelationSuggestionReason =
  | { type: "addedYou" }
  | { type: "hint"; hintedBy: Person | null }
  | { type: "viaInviter"; inviter: Person }
  | { type: "recentlyActive" }
  | { type: "member" };

// The card the relating-decision UI shows: enough for a member to decide
// without navigating away from the suggestion feed.
const cardColumns = {
  ...personColumns,
  avatarPath: profiles.avatarPath,
  bio: profiles.bio,
  keywords: profiles.keywords,
  location: profiles.location,
};

type SuggestionCard = Pick<InferSelectModel<typeof profiles>, keyof typeof cardColumns> & {
  reason: RelationSuggestionReason;
};

// SQL fragment for "the current user has no row in relations pointing
// at this relatee" — used to exclude already-acted-on people from the
// suggestion sources.
const noRelationFromUserTo = (userId: string, relateeRef: SQLWrapper) =>
  sql`NOT EXISTS (SELECT 1 FROM relations rev WHERE rev.rater_id = ${userId} AND rev.ratee_id = ${relateeRef})`;

// Sources 1–5 are enumerated in design-relations.md "Suggestion feed
// sources." Each person appears at most once, in the highest-priority
// source where they qualify. Sources 1–4 land in `suggestions`
// (signal-bearing); source 5 lands in `otherMembers` (catch-all of the rest
// of the directory) so the feed never goes empty while a member remains.
// Hidden and deactivated profiles are filtered from all five sources for
// every caller, admins included — the suggestion feed is member-facing.
export const getRelationSuggestions = async (userId: string) => {
  const notHidden = sql`${profiles.hidden} = false AND ${profiles.deactivatedAt} IS NULL`;

  // First wave: every query that doesn't depend on another, in parallel.
  const [addedMe, hintRows, [me], everyoneElse] = await Promise.all([
    // Source 1 — people who rated me (with a value) and whom I haven't
    // touched back.
    db
      .select(cardColumns)
      .from(relations)
      .innerJoin(profiles, eq(profiles.id, relations.relatorId))
      .where(
        and(
          eq(relations.relateeId, userId),
          isNotNull(relations.value),
          noRelationFromUserTo(userId, relations.relatorId),
          notHidden,
        ),
      )
      .orderBy(desc(relations.updatedAt)),
    // Source 2 — pending hints for me. The hinters are looked up in the
    // second wave rather than aliasing `profiles` twice here.
    db
      .select({ ...cardColumns, hintedBy: relations.hintedBy })
      .from(relations)
      .innerJoin(profiles, eq(profiles.id, relations.relateeId))
      .where(and(eq(relations.relatorId, userId), eq(relations.isHint, true), notHidden))
      .orderBy(desc(relations.updatedAt)),
    db
      .select({ referredBy: profiles.referredBy, lastUpdatedWeb: profiles.lastUpdatedWeb })
      .from(profiles)
      .where(eq(profiles.id, userId)),
    // Source 5 — everybody else. NULLS LAST so a member who's clicked Done
    // at least once outranks a never-engaged one.
    db
      .select(cardColumns)
      .from(profiles)
      .where(and(ne(profiles.id, userId), noRelationFromUserTo(userId, profiles.id), notHidden))
      .orderBy(sql`${profiles.lastUpdatedWeb} DESC NULLS LAST`, asc(profiles.displayName)),
  ]);

  // Second wave: the hinters and my inviter, sources 3 and 4 (which depend
  // on `me`), in parallel again.
  const inviterId = me?.referredBy ?? null;
  const myLastUpdated = me?.lastUpdatedWeb ?? null;
  const personIds = [...hintRows.flatMap((r) => (r.hintedBy ? [r.hintedBy] : [])), ...(inviterId ? [inviterId] : [])];

  const [people, inviterConnections, recentlyActive] = await Promise.all([
    personIds.length > 0 ? db.select(personColumns).from(profiles).where(inArray(profiles.id, personIds)) : [],
    // Source 3 — my inviter's higher-rated connections.
    inviterId
      ? db
          .select(cardColumns)
          .from(relations)
          .innerJoin(profiles, eq(profiles.id, relations.relateeId))
          .where(
            and(
              eq(relations.relatorId, inviterId),
              sql`${relations.value} >= 3`,
              ne(relations.relateeId, userId),
              noRelationFromUserTo(userId, relations.relateeId),
              notHidden,
            ),
          )
          .orderBy(desc(relations.value), desc(relations.updatedAt))
      : [],
    // Source 4 — members whose last_updated_web is more recent than
    // mine (or any value, if mine is null).
    db
      .select(cardColumns)
      .from(profiles)
      .where(
        and(
          isNotNull(profiles.lastUpdatedWeb),
          ne(profiles.id, userId),
          noRelationFromUserTo(userId, profiles.id),
          myLastUpdated ? sql`${profiles.lastUpdatedWeb} > ${myLastUpdated.toISOString()}` : sql`true`,
          notHidden,
        ),
      )
      .orderBy(desc(profiles.lastUpdatedWeb)),
  ]);
  const personById = new Map(people.map((p) => [p.id, p]));
  const inviter = inviterId ? personById.get(inviterId) : undefined;

  // Collect in priority order, skipping anyone already collected, so each
  // person keeps the reason of the highest-priority source they qualify in.
  const seen = new Set<string>([userId]);
  const collect = <T extends { id: string }>(rows: T[], toCard: (row: T) => SuggestionCard) =>
    rows.flatMap((row) => {
      if (seen.has(row.id)) return [];
      seen.add(row.id);
      return [toCard(row)];
    });

  const suggestions = [
    ...collect(addedMe, (row) => ({ ...row, reason: { type: "addedYou" } })),
    ...collect(hintRows, ({ hintedBy, ...row }) => ({
      ...row,
      reason: { type: "hint", hintedBy: hintedBy ? (personById.get(hintedBy) ?? null) : null },
    })),
    // If the inviter row is missing (the FK says it isn't), source 3 is dropped.
    ...(inviter ? collect(inviterConnections, (row) => ({ ...row, reason: { type: "viaInviter", inviter } })) : []),
    ...collect(recentlyActive, (row) => ({ ...row, reason: { type: "recentlyActive" } })),
  ];
  const otherMembers = collect(everyoneElse, (row) => ({ ...row, reason: { type: "member" } }));

  // Resolve stored avatar paths to signed URLs in one batch per array
  // — the chokepoint that keeps raw paths off the wire.
  return { suggestions: await attachAvatarUrls(suggestions), otherMembers: await attachAvatarUrls(otherMembers) };
};

// Both directions of a pair are separate rows; this matches the relator's row
// toward the relatee, as a confirmed relation or as a pending hint.
const pairRow = (params: { relatorId: string; relateeId: string }, isHint: boolean) =>
  and(
    eq(relations.relatorId, params.relatorId),
    eq(relations.relateeId, params.relateeId),
    eq(relations.isHint, isHint),
  );

export const getRelationValue = async (params: {
  relatorId: string;
  relateeId: string;
}): Promise<RelationValue | null> => {
  const [row] = await db.select({ value: relations.value }).from(relations).where(pairRow(params, false));
  return isRelationValue(row?.value) ? row.value : null;
};

export const updateRelationValue = async (params: {
  relatorId: string;
  relateeId: string;
  value: RelationValue;
}): Promise<{ ok: true } | { error: "self_relating" | "relatee_not_found" }> => {
  if (params.relatorId === params.relateeId) return { error: "self_relating" };

  // The `relations_hint_state` check requires value and isHint to move
  // together; a pending hint converting to a confirmed relationship must set
  // both in the same statement.
  try {
    await db
      .insert(relations)
      .values({ ...params, isHint: false })
      .onConflictDoUpdate({
        target: [relations.relatorId, relations.relateeId],
        set: { value: params.value, isHint: false, updatedAt: sql`now()` },
      });
  } catch (err) {
    // 23503 = foreign_key_violation. The only FK that can fail here is
    // relations.ratee_id → profiles.id.
    if ((err as { cause?: { code?: string } })?.cause?.code === "23503") return { error: "relatee_not_found" };
    throw err;
  }
  return { ok: true };
};

// Removes the member's confirmed relationship with `relateeId` — the "No
// Relationship" affordance for a relation made by mistake. Scoped to
// isHint = false so it never silently clears a pending hint (the design
// keeps hint-withdrawal off the relator's plate). Idempotent: a missing
// row reports deleted=false rather than erroring, so a double-click or a
// stale second tab still resolves as success.
export const deleteRelationValue = async (params: { relatorId: string; relateeId: string }) => {
  const result = await db.delete(relations).where(pairRow(params, false)).returning({ relatorId: relations.relatorId });
  return { ok: true, deleted: result.length > 0 } as const;
};

export const createRelationHint = async (params: {
  relatorId: string;
  relateeId: string;
  hintedBy: string;
}): Promise<
  { ok: true; created: boolean } | { error: "self_relating" | "relator_not_found" | "relatee_not_found" }
> => {
  if (params.relatorId === params.relateeId) return { error: "self_relating" };

  const found = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(inArray(profiles.id, [params.relatorId, params.relateeId]));
  const ids = new Set(found.map((r) => r.id));
  if (!ids.has(params.relatorId)) return { error: "relator_not_found" };
  if (!ids.has(params.relateeId)) return { error: "relatee_not_found" };

  // Silent no-op on conflict: an admin re-clicking a hint button
  // shouldn't error, and the relator's existing row is more
  // authoritative than a re-hint anyway.
  const result = await db
    .insert(relations)
    .values({ ...params, value: null, isHint: true })
    .onConflictDoNothing({ target: [relations.relatorId, relations.relateeId] })
    .returning({ relatorId: relations.relatorId });

  return { ok: true, created: result.length > 0 };
};

type HintProfile = Person & { avatarUrl: string | null };

export type PendingHint = {
  relator: HintProfile;
  relatee: HintProfile;
  hintedBy: HintProfile | null;
  createdAt: Date;
};

// All pending hints across the whole network, newest first, for the admin
// /admin Web section. The self-join across profiles is done in JS (two
// queries), as in getRelationSuggestions. Admin-only caller, so no hidden
// filter is applied.
export const listPendingHints = async (): Promise<PendingHint[]> => {
  const rows = await db
    .select({
      relatorId: relations.relatorId,
      relateeId: relations.relateeId,
      hintedBy: relations.hintedBy,
      createdAt: relations.createdAt,
    })
    .from(relations)
    .where(eq(relations.isHint, true))
    .orderBy(desc(relations.createdAt));
  if (rows.length === 0) return [];

  const ids = new Set(rows.flatMap((r) => [r.relatorId, r.relateeId, ...(r.hintedBy ? [r.hintedBy] : [])]));
  const profileRows = await db
    .select({ ...personColumns, avatarPath: profiles.avatarPath })
    .from(profiles)
    .where(inArray(profiles.id, [...ids]));
  const byId = new Map<string, HintProfile>((await attachAvatarUrls(profileRows)).map((p) => [p.id, p]));

  // Skip rows whose relator or relatee profile vanished mid-query;
  // hintedBy stays optional since the FK is set null on delete.
  return rows.flatMap((r) => {
    const relator = byId.get(r.relatorId);
    const relatee = byId.get(r.relateeId);
    if (!relator || !relatee) return [];
    const hintedBy = r.hintedBy ? (byId.get(r.hintedBy) ?? null) : null;
    return [{ relator, relatee, hintedBy, createdAt: r.createdAt }];
  });
};

// Refuses to delete a confirmed relationship — the delete is scoped to
// pending hints only.
export const deleteRelationHint = async (params: {
  relatorId: string;
  relateeId: string;
}): Promise<{ ok: true } | { error: "not_found" }> => {
  const result = await db.delete(relations).where(pairRow(params, true)).returning({ relatorId: relations.relatorId });
  return result.length > 0 ? { ok: true } : { error: "not_found" };
};

export type ValidateHintsResult =
  | { ok: true; ids: string[] }
  | { error: "invalid"; reason: "not_an_array" | "non_uuid" | "self" | "duplicate" | "too_many" | "not_a_member" };

export const validateInviteHints = async (params: {
  hints: unknown;
  inviterId: string;
}): Promise<ValidateHintsResult> => {
  if (params.hints === undefined || params.hints === null) return { ok: true, ids: [] };
  if (!Array.isArray(params.hints)) return { error: "invalid", reason: "not_an_array" };
  if (params.hints.length === 0) return { ok: true, ids: [] };
  if (params.hints.length > HINTS_PER_INVITE_LIMIT) return { error: "invalid", reason: "too_many" };

  const seen = new Set<string>();
  for (const h of params.hints) {
    if (!isUuid(h)) return { error: "invalid", reason: "non_uuid" };
    if (h === params.inviterId) return { error: "invalid", reason: "self" };
    if (seen.has(h)) return { error: "invalid", reason: "duplicate" };
    seen.add(h);
  }

  const ids = [...seen];
  // Hidden accounts are treated as "not a member" for invite-hint
  // purposes — non-admins can't pick them in the typeahead, and the
  // backend refuses them even if a hand-crafted request slips one in.
  const found = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(inArray(profiles.id, ids), eq(profiles.hidden, false)));
  if (found.length !== ids.length) return { error: "invalid", reason: "not_a_member" };

  return { ok: true, ids };
};

// Tx | typeof db lets the materializer run inside the auth-callback
// transaction or, in tests, directly against the connection.
// biome-ignore lint/suspicious/noExplicitAny: Drizzle's published postgres-js transaction type is genuinely `PgTransaction<any, any, any>` for consumers; the wide generic surface is unavoidable here.
type Tx = PgTransaction<any, any, any>;

export const materializeInviteRelations = async (
  tx: Tx | typeof db,
  params: {
    inviteId: string;
    inviterId: string | null;
    redeemerId: string;
    relationValue: number | null;
  },
): Promise<void> => {
  const onConflict = { target: [relations.relatorId, relations.relateeId] };
  if (params.inviterId && params.relationValue !== null) {
    await tx
      .insert(relations)
      .values({ relatorId: params.inviterId, relateeId: params.redeemerId, value: params.relationValue, isHint: false })
      .onConflictDoNothing(onConflict);
  }

  // Skip any hint pointing at the redeemer themselves — it would violate
  // relations_no_self. Normal flows can't produce one, but the auth
  // callback mustn't fail over upstream data weirdness.
  const hints = await tx
    .select({ relateeId: inviteHints.relateeId })
    .from(inviteHints)
    .where(and(eq(inviteHints.inviteId, params.inviteId), ne(inviteHints.relateeId, params.redeemerId)));
  if (hints.length === 0) return;

  await tx
    .insert(relations)
    .values(
      hints.map((h) => ({
        relatorId: params.redeemerId,
        relateeId: h.relateeId,
        value: null,
        isHint: true,
        hintedBy: params.inviterId,
      })),
    )
    .onConflictDoNothing(onConflict);
};
