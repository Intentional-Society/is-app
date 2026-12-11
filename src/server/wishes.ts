import { and, asc, count, desc, eq, inArray, isNull, ne, or, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import {
  isWishReactionKey,
  isWishStatus,
  WISH_ACTIVE_LIMIT,
  WISH_COMMENT_MAX,
  WISH_DESCRIPTION_MAX,
  WISH_REACTIONS,
  WISH_TITLE_MAX,
  type WishReactionKey,
  type WishStatus,
} from "@/lib/wishes";

import { db } from "./db";
import { asObject, NOT_AN_OBJECT, type Parsed } from "./parse";
import { comments, profiles, reactions, wishes } from "./schema";

// The reactable_type / commentable_type of a wish in the polymorphic
// reactions and comments tables.
const WISH_TYPE = "wishes";

export type Wish = typeof wishes.$inferSelect;

// ─── Body parsers ────────────────────────────────────────────────────────────

const parseTitle = (value: unknown, rule: string): Parsed<{ title: string }> => {
  if (typeof value !== "string" || !value.trim()) return { error: `title ${rule}` };
  const title = value.trim();
  if (title.length > WISH_TITLE_MAX) return { error: `title must be ${WISH_TITLE_MAX} characters or fewer` };
  return { title };
};

// A blank description is stored as null.
const parseDescription = (value: unknown): Parsed<{ description: string | null }> => {
  if (value !== null && typeof value !== "string") return { error: "description must be a string or null" };
  const description = value?.trim() || null;
  if (description !== null && description.length > WISH_DESCRIPTION_MAX) {
    return { error: `description must be ${WISH_DESCRIPTION_MAX} characters or fewer` };
  }
  return { description };
};

export const parseWishCreate = (body: unknown): Parsed<{ title: string; description: string | null }> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const title = parseTitle(obj.title, "is required");
  if ("error" in title) return title;
  const description = parseDescription(obj.description ?? null);
  if ("error" in description) return description;
  return { ...title, ...description };
};

export type WishUpdate = { title?: string; description?: string | null; status?: WishStatus };

// At least one key is required.
export const parseWishUpdate = (body: unknown): Parsed<WishUpdate> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const result: WishUpdate = {};
  if (obj.title !== undefined) {
    const title = parseTitle(obj.title, "must be a non-empty string");
    if ("error" in title) return title;
    result.title = title.title;
  }
  if (obj.description !== undefined) {
    const description = parseDescription(obj.description);
    if ("error" in description) return description;
    result.description = description.description;
  }
  if (obj.status !== undefined) {
    if (!isWishStatus(obj.status)) return { error: "status must be active, archived, or fulfilled" };
    result.status = obj.status;
  }
  if (Object.keys(result).length === 0) return { error: "at least one field is required" };
  return result;
};

export const parseWishReaction = (body: unknown): Parsed<{ emoji: WishReactionKey }> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (!isWishReactionKey(obj.emoji)) {
    return { error: `emoji must be one of ${WISH_REACTIONS.map((r) => r.key).join(", ")}` };
  }
  return { emoji: obj.emoji };
};

export const parseWishComment = (body: unknown): Parsed<{ body: string }> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (typeof obj.body !== "string" || !obj.body.trim()) return { error: "body is required" };
  const text = obj.body.trim();
  if (text.length > WISH_COMMENT_MAX) return { error: `comment must be ${WISH_COMMENT_MAX} characters or fewer` };
  return { body: text };
};

// ─── Visibility ──────────────────────────────────────────────────────────────

// Join condition for the profile behind `authorColumn`: the viewer's own rows
// always pass, anyone else's only while their profile is listed (not hidden,
// not deactivated). A hidden member still sees and manages their own wishes.
const listedOrOwn = (authorColumn: AnyPgColumn, viewerId: string): SQL | undefined =>
  and(
    eq(authorColumn, profiles.id),
    or(eq(authorColumn, viewerId), and(eq(profiles.hidden, false), isNull(profiles.deactivatedAt))),
  );

// Reaction and comment counts per wish, from listed authors and the viewer.
async function attachWishCounts<T extends { id: string }>(
  wishList: T[],
  viewerId: string,
): Promise<(T & { reactionCount: number; commentCount: number })[]> {
  if (wishList.length === 0) return [];
  const ids = wishList.map((w) => w.id);
  const [reactionCounts, commentCounts] = await Promise.all([
    db
      .select({ id: reactions.reactableId, cnt: count() })
      .from(reactions)
      .innerJoin(profiles, listedOrOwn(reactions.authorId, viewerId))
      .where(and(eq(reactions.reactableType, WISH_TYPE), inArray(reactions.reactableId, ids)))
      .groupBy(reactions.reactableId),
    db
      .select({ id: comments.commentableId, cnt: count() })
      .from(comments)
      .innerJoin(profiles, listedOrOwn(comments.authorId, viewerId))
      .where(and(eq(comments.commentableType, WISH_TYPE), inArray(comments.commentableId, ids)))
      .groupBy(comments.commentableId),
  ]);
  const rcMap = new Map(reactionCounts.map((r) => [r.id, r.cnt]));
  const ccMap = new Map(commentCounts.map((c) => [c.id, c.cnt]));
  return wishList.map((w) => ({ ...w, reactionCount: rcMap.get(w.id) ?? 0, commentCount: ccMap.get(w.id) ?? 0 }));
}

// ─── Wishes ──────────────────────────────────────────────────────────────────

export async function listMyWishes(authorId: string) {
  const wishList = await db.select().from(wishes).where(eq(wishes.authorId, authorId)).orderBy(asc(wishes.createdAt));
  return attachWishCounts(wishList, authorId);
}

async function getOwnWish(id: string, authorId: string): Promise<Wish | null> {
  const [row] = await db
    .select()
    .from(wishes)
    .where(and(eq(wishes.id, id), eq(wishes.authorId, authorId)))
    .limit(1);
  return row ?? null;
}

// The wish, when its author is listed or is the viewer.
export async function getVisibleWish(id: string, viewerId: string): Promise<Wish | null> {
  const [row] = await db
    .select({ wish: wishes })
    .from(wishes)
    .innerJoin(profiles, listedOrOwn(wishes.authorId, viewerId))
    .where(eq(wishes.id, id))
    .limit(1);
  return row?.wish ?? null;
}

export async function createWish({
  authorId,
  title,
  description,
}: {
  authorId: string;
  title: string;
  description: string | null;
}): Promise<{ wish: Wish } | { error: "wish_limit_reached" }> {
  // A soft limit: two concurrent creates can both see room and land one past it.
  const [{ cnt }] = await db
    .select({ cnt: count() })
    .from(wishes)
    .where(and(eq(wishes.authorId, authorId), eq(wishes.status, "active")));
  if (cnt >= WISH_ACTIVE_LIMIT) return { error: "wish_limit_reached" };
  const [wish] = await db.insert(wishes).values({ authorId, title, description }).returning();
  return { wish };
}

// Applies the update in one statement whose WHERE carries the status rules, so
// no read can go stale before the write:
//  - reopening (→ active) needs room under the active limit, unless the wish is
//    already active. A soft limit, as in createWish.
//  - a fulfilled wish can be reopened but not archived.
// Any other status change, and title/description edits, always apply.
export async function updateWish({
  id,
  authorId,
  ...update
}: WishUpdate & { id: string; authorId: string }): Promise<
  { wish: Wish } | { error: "not_found" | "wish_limit_reached" | "invalid_transition" }
> {
  const statusRule =
    update.status === "active"
      ? or(
          eq(wishes.status, "active"),
          sql`(SELECT count(*) FROM wishes AS mine WHERE mine.author_id = ${authorId}::uuid AND mine.status = 'active') < ${WISH_ACTIVE_LIMIT}`,
        )
      : update.status === "archived"
        ? ne(wishes.status, "fulfilled")
        : undefined;
  const [updated] = await db
    .update(wishes)
    .set(update)
    .where(and(eq(wishes.id, id), eq(wishes.authorId, authorId), statusRule))
    .returning();
  if (updated) return { wish: updated };
  if (!statusRule || !(await getOwnWish(id, authorId))) return { error: "not_found" };
  return { error: update.status === "active" ? "wish_limit_reached" : "invalid_transition" };
}

// Reactions and comments have no FK to the wish, so a delete takes them in the
// same statement.
export async function deleteWish({ id, authorId }: { id: string; authorId: string }) {
  const [row] = await db.execute<{ id: string }>(sql`
    WITH del_wish AS (
      DELETE FROM wishes WHERE id = ${id}::uuid AND author_id = ${authorId}::uuid
      RETURNING id
    ),
    del_reactions AS (
      DELETE FROM reactions
      WHERE reactable_type = ${WISH_TYPE} AND reactable_id IN (SELECT id FROM del_wish)
    ),
    del_comments AS (
      DELETE FROM comments
      WHERE commentable_type = ${WISH_TYPE} AND commentable_id IN (SELECT id FROM del_wish)
    )
    SELECT id FROM del_wish
  `);
  if (!row) return { error: "not_found" as const };
  return { ok: true as const };
}

// Deletes every wish the members wrote, with the reactions and comments on
// them, in one statement. For account deletion and the e2e reset: the profile
// cascade would take the wishes but leave their reactions and comments behind.
export async function deleteWishesByAuthors(authorIds: string[]) {
  if (authorIds.length === 0) return;
  await db.execute(sql`
    WITH del_wishes AS (
      DELETE FROM wishes WHERE ${inArray(wishes.authorId, authorIds)}
      RETURNING id
    ),
    del_reactions AS (
      DELETE FROM reactions
      WHERE reactable_type = ${WISH_TYPE} AND reactable_id IN (SELECT id FROM del_wishes)
    )
    DELETE FROM comments
    WHERE commentable_type = ${WISH_TYPE} AND commentable_id IN (SELECT id FROM del_wishes)
  `);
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

// The newest active wishes from listed members other than the viewer, with
// their authors, plus the uncapped total.
export async function listAllActiveWishesForDiscover(viewerId: string) {
  const visibilityWhere = and(
    eq(wishes.status, "active"),
    ne(profiles.id, viewerId),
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
  return { wishes: await attachWishCounts(wishList, viewerId), total: countRow?.total ?? 0 };
}

// ─── Reactions ───────────────────────────────────────────────────────────────

// Reaction counts per key, from listed members and the viewer, and the keys
// the viewer has set.
export async function listWishReactions(wishId: string, viewerId: string) {
  const rows = await db
    .select({ emoji: reactions.emoji, authorId: reactions.authorId })
    .from(reactions)
    .innerJoin(profiles, listedOrOwn(reactions.authorId, viewerId))
    .where(and(eq(reactions.reactableType, WISH_TYPE), eq(reactions.reactableId, wishId)));

  const counts = Object.fromEntries(WISH_REACTIONS.map((r) => [r.key, 0])) as Record<WishReactionKey, number>;
  const mine: WishReactionKey[] = [];
  for (const row of rows) {
    if (!isWishReactionKey(row.emoji)) continue;
    counts[row.emoji] += 1;
    if (row.authorId === viewerId) mine.push(row.emoji);
  }
  return { counts, mine };
}

// Adds the reaction if absent, removes it if present. onConflictDoNothing
// absorbs the unique-key race between two concurrent adds.
export async function toggleWishReaction({
  wishId,
  authorId,
  emoji,
}: {
  wishId: string;
  authorId: string;
  emoji: WishReactionKey;
}) {
  const [deleted] = await db
    .delete(reactions)
    .where(
      and(
        eq(reactions.reactableType, WISH_TYPE),
        eq(reactions.reactableId, wishId),
        eq(reactions.authorId, authorId),
        eq(reactions.emoji, emoji),
      ),
    )
    .returning({ id: reactions.id });
  if (deleted) return { added: false };

  await db
    .insert(reactions)
    .values({ reactableType: WISH_TYPE, reactableId: wishId, authorId, emoji })
    .onConflictDoNothing();
  return { added: true };
}

// ─── Comments ────────────────────────────────────────────────────────────────

// Oldest first, from listed members and the viewer.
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
    .innerJoin(profiles, listedOrOwn(comments.authorId, viewerId))
    .where(and(eq(comments.commentableType, WISH_TYPE), eq(comments.commentableId, wishId)))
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
    .values({ commentableType: WISH_TYPE, commentableId: wishId, authorId, body })
    .returning();
  return comment;
}

// Authors only: someone else's comment is a not_found.
export async function deleteWishComment({ id, authorId, wishId }: { id: string; authorId: string; wishId: string }) {
  const [deleted] = await db
    .delete(comments)
    .where(
      and(
        eq(comments.id, id),
        eq(comments.authorId, authorId),
        eq(comments.commentableType, WISH_TYPE),
        eq(comments.commentableId, wishId),
      ),
    )
    .returning({ id: comments.id });
  if (!deleted) return { error: "not_found" as const };
  return { ok: true as const };
}
