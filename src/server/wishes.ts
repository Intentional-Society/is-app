import { and, asc, count, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { db } from "./db";
import { comments, profiles, reactions, wishes } from "./schema";

const WISH_TITLE_MAX = 200;
const WISH_DESCRIPTION_MAX = 5000;
export const COMMENT_BODY_MAX = 5000;

export type WishStatus = "active" | "archived" | "fulfilled";
export type WishReactionEmoji = "love" | "me_too" | "supportive" | "help";

export const REACTION_EMOJIS: { key: WishReactionEmoji; label: string; emoji: string }[] = [
  { key: "love", label: "Love it!", emoji: "❤️" },
  { key: "me_too", label: "Me too!", emoji: "🙌" },
  { key: "supportive", label: "Supportive", emoji: "🌟" },
  { key: "help", label: "Let me help!", emoji: "🤝" },
];

function isWishStatus(value: unknown): value is WishStatus {
  return value === "active" || value === "archived" || value === "fulfilled";
}

export function isWishReactionEmoji(value: unknown): value is WishReactionEmoji {
  return value === "love" || value === "me_too" || value === "supportive" || value === "help";
}

export function parseWishCreate(body: unknown): { title: string; description: string | null } | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "body must be a JSON object" };
  }
  const obj = body as Record<string, unknown>;
  if (typeof obj.title !== "string" || !obj.title.trim()) {
    return { error: "title is required" };
  }
  if (obj.title.trim().length > WISH_TITLE_MAX) {
    return { error: `title must be ${WISH_TITLE_MAX} characters or fewer` };
  }
  if (obj.description !== undefined && obj.description !== null && typeof obj.description !== "string") {
    return { error: "description must be a string or null" };
  }
  const description = typeof obj.description === "string" ? obj.description.trim() || null : null;
  if (description !== null && description.length > WISH_DESCRIPTION_MAX) {
    return { error: `description must be ${WISH_DESCRIPTION_MAX} characters or fewer` };
  }
  return { title: obj.title.trim(), description };
}

export function parseWishUpdate(
  body: unknown,
): { title?: string; description?: string | null; status?: WishStatus } | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "body must be a JSON object" };
  }
  const obj = body as Record<string, unknown>;
  const result: { title?: string; description?: string | null; status?: WishStatus } = {};

  if (obj.title !== undefined) {
    if (typeof obj.title !== "string" || !obj.title.trim()) {
      return { error: "title must be a non-empty string" };
    }
    if (obj.title.trim().length > WISH_TITLE_MAX) {
      return { error: `title must be ${WISH_TITLE_MAX} characters or fewer` };
    }
    result.title = obj.title.trim();
  }

  if (obj.description !== undefined) {
    if (obj.description !== null && typeof obj.description !== "string") {
      return { error: "description must be a string or null" };
    }
    const description = typeof obj.description === "string" ? obj.description.trim() || null : null;
    if (description !== null && description.length > WISH_DESCRIPTION_MAX) {
      return { error: `description must be ${WISH_DESCRIPTION_MAX} characters or fewer` };
    }
    result.description = description;
  }

  if (obj.status !== undefined) {
    if (!isWishStatus(obj.status)) {
      return { error: "status must be active, archived, or fulfilled" };
    }
    result.status = obj.status;
  }

  if (Object.keys(result).length === 0) {
    return { error: "at least one field is required" };
  }

  return result;
}

async function attachWishCounts<T extends { id: string }>(
  wishList: T[],
  viewerId?: string,
): Promise<(T & { reactionCount: number; commentCount: number })[]> {
  if (wishList.length === 0) return wishList.map((w) => ({ ...w, reactionCount: 0, commentCount: 0 }));
  const ids = wishList.map((w) => w.id);
  const reactionJoin = viewerId
    ? and(
        eq(reactions.authorId, profiles.id),
        or(eq(reactions.authorId, viewerId), and(eq(profiles.hidden, false), isNull(profiles.deactivatedAt))),
      )
    : and(eq(reactions.authorId, profiles.id), eq(profiles.hidden, false), isNull(profiles.deactivatedAt));
  const commentJoin = viewerId
    ? and(
        eq(comments.authorId, profiles.id),
        or(eq(comments.authorId, viewerId), and(eq(profiles.hidden, false), isNull(profiles.deactivatedAt))),
      )
    : and(eq(comments.authorId, profiles.id), eq(profiles.hidden, false), isNull(profiles.deactivatedAt));
  const [reactionCounts, commentCounts] = await Promise.all([
    db
      .select({ id: reactions.reactableId, cnt: count() })
      .from(reactions)
      .innerJoin(profiles, reactionJoin)
      .where(and(eq(reactions.reactableType, "wishes"), inArray(reactions.reactableId, ids)))
      .groupBy(reactions.reactableId),
    db
      .select({ id: comments.commentableId, cnt: count() })
      .from(comments)
      .innerJoin(profiles, commentJoin)
      .where(and(eq(comments.commentableType, "wishes"), inArray(comments.commentableId, ids)))
      .groupBy(comments.commentableId),
  ]);
  const rcMap = new Map(reactionCounts.map((r) => [r.id, r.cnt]));
  const ccMap = new Map(commentCounts.map((c) => [c.id, c.cnt]));
  return wishList.map((w) => ({ ...w, reactionCount: rcMap.get(w.id) ?? 0, commentCount: ccMap.get(w.id) ?? 0 }));
}

export async function listMyWishes(authorId: string) {
  const wishList = await db.select().from(wishes).where(eq(wishes.authorId, authorId)).orderBy(asc(wishes.createdAt));
  return attachWishCounts(wishList, authorId);
}

// Returns the wish if it belongs to the given author (ownership check only).
export async function getOwnWish(id: string, authorId: string) {
  const [row] = await db
    .select()
    .from(wishes)
    .where(and(eq(wishes.id, id), eq(wishes.authorId, authorId)))
    .limit(1);
  return row ?? null;
}

// Returns the wish when the author is visible (not hidden/deactivated).
// The wish author always passes — a hidden member can still read and
// interact with their own wishes.
export async function getVisibleWish(id: string, viewerId: string) {
  const [row] = await db
    .select({ wish: wishes })
    .from(wishes)
    .innerJoin(
      profiles,
      and(
        eq(wishes.authorId, profiles.id),
        or(eq(wishes.authorId, viewerId), and(eq(profiles.hidden, false), isNull(profiles.deactivatedAt))),
      ),
    )
    .where(eq(wishes.id, id))
    .limit(1);
  return row?.wish ?? null;
}

// Raw-row type returned by db.execute on the wishes table.
type WishRow = {
  id: string;
  author_id: string;
  title: string;
  description: string | null;
  status: string;
  created_at: string;
  updated_at: string;
};

function mapWishRow(row: WishRow) {
  return {
    id: row.id,
    authorId: row.author_id,
    title: row.title,
    description: row.description,
    status: row.status as WishStatus,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

export async function createWish({
  authorId,
  title,
  description,
}: {
  authorId: string;
  title: string;
  description: string | null;
}) {
  // Atomically increment the counter and insert, in one statement.
  // The UPDATE acquires a write lock on the profile row, so two concurrent
  // requests at count=29 are serialized: the second sees count=30 after the
  // first commits and fails the < 30 check.
  const [row] = await db.execute<WishRow>(sql`
    WITH inc AS (
      UPDATE profiles
      SET active_wish_count = active_wish_count + 1
      WHERE id = ${authorId}::uuid AND active_wish_count < 30
      RETURNING id
    )
    INSERT INTO wishes (id, author_id, title, description)
    SELECT gen_random_uuid(), ${authorId}::uuid, ${title}, ${description}
    FROM inc
    RETURNING *
  `);
  if (!row) return { error: "wish_limit_reached" as const };
  return { wish: mapWishRow(row) };
}

export async function updateWish({
  id,
  authorId,
  title,
  description,
  status,
}: {
  id: string;
  authorId: string;
  title?: string;
  description?: string | null;
  status?: WishStatus;
}) {
  // Extra SET clauses for optional title/description changes.
  const titleClause = title !== undefined ? sql`, title = ${title}` : sql``;
  const descClause = description !== undefined ? sql`, description = ${description}` : sql``;

  if (status === "active") {
    // FOR UPDATE on the wish row serializes concurrent reactivations — the second
    // request waits, re-reads status='active' after the first commits, and exits
    // the EXISTS check without incrementing. Only one increment per transition.
    const [row] = await db.execute<WishRow>(sql`
      WITH inc AS (
        UPDATE profiles
        SET active_wish_count = active_wish_count + 1
        WHERE id = ${authorId}::uuid AND active_wish_count < 30
          AND EXISTS (
            SELECT 1 FROM wishes
            WHERE id = ${id}::uuid AND author_id = ${authorId}::uuid AND status != 'active'
            FOR UPDATE
          )
        RETURNING id
      )
      UPDATE wishes
      SET status = 'active'${titleClause}${descClause}, updated_at = now()
      WHERE id = ${id}::uuid AND author_id = ${authorId}::uuid
        AND (status = 'active' OR EXISTS (SELECT 1 FROM inc))
      RETURNING *
    `);
    if (!row) {
      const exists = await getOwnWish(id, authorId);
      if (!exists) return { error: "not_found" as const };
      if (exists.status === "active") return { wish: exists }; // concurrent reopen already succeeded
      return { error: "wish_limit_reached" as const };
    }
    return { wish: mapWishRow(row) };
  }

  if (status === "archived" || status === "fulfilled") {
    // FOR UPDATE re-reads the current status after acquiring the row lock, so
    // snap.old_status is correct even when a concurrent request changed the row
    // while this one waited. upd guards fulfilled→anything (idempotent ok; other
    // blocked). dec only decrements when the transition was from active.
    const [row] = await db.execute<WishRow>(sql`
      WITH snap AS (
        SELECT status AS old_status FROM wishes
        WHERE id = ${id}::uuid AND author_id = ${authorId}::uuid
        FOR UPDATE
      ),
      upd AS (
        UPDATE wishes
        SET status = ${status}${titleClause}${descClause}, updated_at = now()
        WHERE id = ${id}::uuid AND author_id = ${authorId}::uuid
          AND EXISTS (SELECT 1 FROM snap WHERE old_status != 'fulfilled')
        RETURNING *
      ),
      dec AS (
        UPDATE profiles
        SET active_wish_count = GREATEST(active_wish_count - 1, 0)
        WHERE id = ${authorId}::uuid
          AND EXISTS (SELECT 1 FROM snap WHERE old_status = 'active')
      )
      SELECT * FROM upd
    `);
    if (!row) {
      const exists = await getOwnWish(id, authorId);
      if (!exists) return { error: "not_found" as const };
      if (exists.status === status) return { wish: exists }; // idempotent: concurrent request already set this status
      return { error: "not_found" as const }; // fulfilled → different status, blocked
    }
    return { wish: mapWishRow(row) };
  }

  // No status change: title/description update only.
  const fields: Partial<typeof wishes.$inferInsert> = {};
  if (title !== undefined) fields.title = title;
  if (description !== undefined) fields.description = description;
  const [updated] = await db
    .update(wishes)
    .set(fields)
    .where(and(eq(wishes.id, id), eq(wishes.authorId, authorId)))
    .returning();
  if (!updated) return { error: "not_found" as const };
  return { wish: updated };
}

export async function deleteWish({ id, authorId }: { id: string; authorId: string }) {
  // Single CTE: orphan cleanup is conditional on the wish deletion succeeding
  // (ownership check). Counter decrements only when the deleted wish was active.
  const [row] = await db.execute<{ id: string }>(sql`
    WITH del_wish AS (
      DELETE FROM wishes WHERE id = ${id}::uuid AND author_id = ${authorId}::uuid
      RETURNING id, status
    ),
    dec AS (
      UPDATE profiles
      SET active_wish_count = GREATEST(active_wish_count - 1, 0)
      WHERE id = ${authorId}::uuid
        AND EXISTS (SELECT 1 FROM del_wish WHERE status = 'active')
    ),
    del_reactions AS (
      DELETE FROM reactions
      WHERE reactable_type = 'wishes' AND reactable_id IN (SELECT id FROM del_wish)
    ),
    del_comments AS (
      DELETE FROM comments
      WHERE commentable_type = 'wishes' AND commentable_id IN (SELECT id FROM del_wish)
    )
    SELECT id FROM del_wish
  `);
  if (!row) return { error: "not_found" as const };
  return { ok: true as const };
}

export async function listActiveWishesForMember(profileId: string, viewerId: string) {
  const wishList = await db
    .select()
    .from(wishes)
    .where(and(eq(wishes.authorId, profileId), eq(wishes.status, "active")))
    .orderBy(asc(wishes.createdAt));
  return attachWishCounts(wishList, viewerId);
}

const DISCOVER_LIMIT = 50;

// Returns most recent active wishes from non-hidden, active members
// other than the current user, with author info, plus a total count so
// the UI can show an accurate number even when results are capped.
export async function listAllActiveWishesForDiscover(excludeId: string) {
  const visibilityWhere = and(
    eq(wishes.status, "active"),
    ne(profiles.id, excludeId),
    eq(profiles.hidden, false),
    isNull(profiles.deactivatedAt),
  );
  const [wishList, [countRow]] = await Promise.all([
    db
      .select({
        id: wishes.id,
        title: wishes.title,
        description: wishes.description,
        createdAt: wishes.createdAt,
        authorId: profiles.id,
        authorDisplayName: profiles.displayName,
        authorSlug: profiles.slug,
      })
      .from(wishes)
      .innerJoin(profiles, eq(wishes.authorId, profiles.id))
      .where(visibilityWhere)
      .orderBy(desc(wishes.createdAt))
      .limit(DISCOVER_LIMIT),
    db
      .select({ total: count() })
      .from(wishes)
      .innerJoin(profiles, eq(wishes.authorId, profiles.id))
      .where(visibilityWhere),
  ]);
  const withCounts = await attachWishCounts(wishList, excludeId);
  return { wishes: withCounts, total: countRow?.total ?? 0 };
}

// Returns reaction counts per emoji and which ones the viewer has set.
export async function listWishReactions(wishId: string, viewerId: string) {
  const rows = await db
    .select({ emoji: reactions.emoji, authorId: reactions.authorId })
    .from(reactions)
    .innerJoin(
      profiles,
      and(
        eq(reactions.authorId, profiles.id),
        or(eq(reactions.authorId, viewerId), and(eq(profiles.hidden, false), isNull(profiles.deactivatedAt))),
      ),
    )
    .where(and(eq(reactions.reactableType, "wishes"), eq(reactions.reactableId, wishId)));

  const counts: Record<WishReactionEmoji, number> = { love: 0, me_too: 0, supportive: 0, help: 0 };
  const mine = new Set<WishReactionEmoji>();
  for (const row of rows) {
    if (!isWishReactionEmoji(row.emoji)) continue;
    counts[row.emoji] = (counts[row.emoji] ?? 0) + 1;
    if (row.authorId === viewerId) mine.add(row.emoji);
  }
  return { counts, mine: [...mine] };
}

// Toggle a reaction: add if absent, remove if present. Returns the new state.
// onConflictDoNothing on the INSERT guards against the 23505 unique-constraint
// violation when two concurrent adds race.
export async function toggleWishReaction({
  wishId,
  authorId,
  emoji,
}: {
  wishId: string;
  authorId: string;
  emoji: WishReactionEmoji;
}) {
  const whereClause = and(
    eq(reactions.reactableType, "wishes"),
    eq(reactions.reactableId, wishId),
    eq(reactions.authorId, authorId),
    eq(reactions.emoji, emoji),
  );

  const [deleted] = await db.delete(reactions).where(whereClause).returning({ id: reactions.id });
  if (deleted) return { added: false };

  await db
    .insert(reactions)
    .values({ reactableType: "wishes", reactableId: wishId, authorId, emoji })
    .onConflictDoNothing();
  return { added: true };
}

export async function listWishComments(wishId: string, viewerId: string) {
  return db
    .select({
      id: comments.id,
      body: comments.body,
      createdAt: comments.createdAt,
      authorId: profiles.id,
      authorDisplayName: profiles.displayName,
      authorSlug: profiles.slug,
    })
    .from(comments)
    .innerJoin(
      profiles,
      and(
        eq(comments.authorId, profiles.id),
        or(eq(comments.authorId, viewerId), and(eq(profiles.hidden, false), isNull(profiles.deactivatedAt))),
      ),
    )
    .where(and(eq(comments.commentableType, "wishes"), eq(comments.commentableId, wishId)))
    .orderBy(asc(comments.createdAt));
}

export async function createWishComment({
  wishId,
  authorId,
  body,
}: {
  wishId: string;
  authorId: string;
  body: string;
}) {
  const [comment] = await db
    .insert(comments)
    .values({ commentableType: "wishes", commentableId: wishId, authorId, body })
    .returning();
  return { comment };
}

export async function deleteWishComment({ id, authorId, wishId }: { id: string; authorId: string; wishId: string }) {
  const [deleted] = await db
    .delete(comments)
    .where(
      and(
        eq(comments.id, id),
        eq(comments.authorId, authorId),
        eq(comments.commentableType, "wishes"),
        eq(comments.commentableId, wishId),
      ),
    )
    .returning();
  if (!deleted) return { error: "not_found" as const };
  return { ok: true as const };
}
