import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

import { WISH_ACTIVE_LIMIT, WISH_COMMENT_MAX, WISH_DESCRIPTION_MAX, WISH_TITLE_MAX } from "@/lib/wishes";
import app from "@/server/api";
import { db } from "@/server/db";
import { comments, reactions, wishes } from "@/server/schema";
import {
  deleteWishesByAuthors,
  parseWishComment,
  parseWishCreate,
  parseWishReaction,
  parseWishUpdate,
} from "@/server/wishes";

import { authAs, cleanup, createUser, jsonInit } from "./helpers";

type WishStatus = "active" | "archived" | "fulfilled";

describe("wish body parsers", () => {
  it("parseWishCreate trims, and stores a blank or missing description as null", () => {
    expect(parseWishCreate({ title: "  A garden  ", description: "  with bees " })).toEqual({
      title: "A garden",
      description: "with bees",
    });
    expect(parseWishCreate({ title: "A garden", description: "   " })).toEqual({
      title: "A garden",
      description: null,
    });
    expect(parseWishCreate({ title: "A garden" })).toEqual({ title: "A garden", description: null });
  });

  it("parseWishCreate rejects a missing, blank or too-long title", () => {
    expect(parseWishCreate({})).toEqual({ error: "title is required" });
    expect(parseWishCreate({ title: "   " })).toEqual({ error: "title is required" });
    expect(parseWishCreate({ title: "x".repeat(WISH_TITLE_MAX) })).not.toHaveProperty("error");
    expect(parseWishCreate({ title: "x".repeat(WISH_TITLE_MAX + 1) })).toHaveProperty("error");
  });

  it("parseWishCreate rejects a non-string or too-long description and a non-object body", () => {
    expect(parseWishCreate({ title: "t", description: 5 })).toEqual({
      error: "description must be a string or null",
    });
    expect(parseWishCreate({ title: "t", description: "x".repeat(WISH_DESCRIPTION_MAX + 1) })).toHaveProperty("error");
    expect(parseWishCreate([])).toEqual({ error: "body must be a JSON object" });
    expect(parseWishCreate(null)).toEqual({ error: "body must be a JSON object" });
  });

  it("parseWishUpdate takes any subset of fields, and at least one", () => {
    expect(parseWishUpdate({ status: "archived" })).toEqual({ status: "archived" });
    expect(parseWishUpdate({ description: null })).toEqual({ description: null });
    expect(parseWishUpdate({ title: " New " })).toEqual({ title: "New" });
    expect(parseWishUpdate({})).toEqual({ error: "at least one field is required" });
    expect(parseWishUpdate({ status: "deleted" })).toEqual({ error: "status must be active, archived, or fulfilled" });
    expect(parseWishUpdate({ title: "" })).toEqual({ error: "title must be a non-empty string" });
  });

  it("parseWishReaction accepts only the fixed reaction keys", () => {
    expect(parseWishReaction({ emoji: "love" })).toEqual({ emoji: "love" });
    expect(parseWishReaction({ emoji: "❤️" })).toHaveProperty("error");
    expect(parseWishReaction({})).toHaveProperty("error");
  });

  it("parseWishComment trims and bounds the body", () => {
    expect(parseWishComment({ body: "  hi  " })).toEqual({ body: "hi" });
    expect(parseWishComment({ body: "  " })).toEqual({ error: "body is required" });
    expect(parseWishComment({ body: "x".repeat(WISH_COMMENT_MAX + 1) })).toHaveProperty("error");
  });
});

describe("Wishes API", () => {
  let alice: string;
  let bob: string;

  const seedWish = async (authorId: string, values: { title?: string; status?: WishStatus } = {}) => {
    const [row] = await db
      .insert(wishes)
      .values({ authorId, title: values.title ?? "A wish", status: values.status ?? "active" })
      .returning({ id: wishes.id });
    return row.id;
  };

  const seedWishes = (authorId: string, n: number, status: WishStatus = "active") =>
    db.insert(wishes).values(Array.from({ length: n }, (_, i) => ({ authorId, title: `Wish ${i}`, status })));

  const wishRow = async (id: string) => (await db.select().from(wishes).where(eq(wishes.id, id)))[0];

  const patch = (id: string, body: unknown) => app.request(`/api/wishes/${id}`, jsonInit("PATCH", body));
  const react = (id: string, emoji: string) => app.request(`/api/wishes/${id}/reactions`, jsonInit("POST", { emoji }));
  const comment = (id: string, body: string) => app.request(`/api/wishes/${id}/comments`, jsonInit("POST", { body }));
  const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;

  type ListedWish = { id: string; title: string; status: string; reactionCount: number; commentCount: number };
  type Reactions = { counts: Record<string, number>; mine: string[] };
  type CommentRow = { id: string; body: string; authorId: string };

  beforeEach(async () => {
    alice = await createUser({ displayName: "Alice Wisher", hidden: false });
    bob = await createUser({ displayName: "Bob Friend", hidden: false });
  });

  afterEach(cleanup);

  it("requires sign-in", async () => {
    authAs(null);
    expect((await app.request("/api/wishes")).status).toBe(401);
    expect((await app.request("/api/wishes/discover")).status).toBe(401);
  });

  describe("my wishes", () => {
    it("creates a wish and lists it with zero counts", async () => {
      authAs(alice);
      const res = await app.request("/api/wishes", jsonInit("POST", { title: "  Learn the cello ", description: "" }));
      expect(res.status).toBe(201);
      const { wish } = await json<{ wish: { id: string; title: string; description: null; status: string } }>(res);
      expect(wish).toMatchObject({ title: "Learn the cello", description: null, status: "active" });

      const { wishes: mine } = await json<{ wishes: ListedWish[] }>(app.request("/api/wishes"));
      expect(mine).toEqual([expect.objectContaining({ id: wish.id, reactionCount: 0, commentCount: 0 })]);
    });

    it("lists only the viewer's own wishes, every status, oldest first", async () => {
      const first = await seedWish(alice, { status: "archived" });
      const second = await seedWish(alice, { status: "fulfilled" });
      await seedWish(bob);
      authAs(alice);
      const { wishes: mine } = await json<{ wishes: ListedWish[] }>(app.request("/api/wishes"));
      expect(mine.map((w) => w.id)).toEqual([first, second]);
    });

    it("400s on an invalid body or a non-JSON content type", async () => {
      authAs(alice);
      expect((await app.request("/api/wishes", jsonInit("POST", { title: "" }))).status).toBe(400);
      const textBody = await app.request("/api/wishes", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: JSON.stringify({ title: "t" }),
      });
      expect(textBody.status).toBe(400);
    });

    it(`stops a member at ${WISH_ACTIVE_LIMIT} active wishes; past wishes don't count`, async () => {
      await seedWishes(alice, WISH_ACTIVE_LIMIT - 1);
      await seedWishes(alice, 3, "archived");
      authAs(alice);
      expect((await app.request("/api/wishes", jsonInit("POST", { title: "last one" }))).status).toBe(201);
      const full = await app.request("/api/wishes", jsonInit("POST", { title: "one too many" }));
      expect(full.status).toBe(422);
      expect(await full.json()).toEqual({ error: "wish_limit_reached" });
    });

    it("edits the title and description", async () => {
      const id = await seedWish(alice);
      authAs(alice);
      const res = await patch(id, { title: "Renamed", description: "Now with detail" });
      expect(res.status).toBe(200);
      expect(await wishRow(id)).toMatchObject({ title: "Renamed", description: "Now with detail", status: "active" });
    });

    it("404s on someone else's wish, an unknown id and a malformed id, and leaves the wish alone", async () => {
      const id = await seedWish(bob, { title: "Bob's" });
      authAs(alice);
      expect((await patch(id, { title: "Hijacked" })).status).toBe(404);
      expect((await app.request(`/api/wishes/${id}`, { method: "DELETE" })).status).toBe(404);
      expect((await patch(randomUUID(), { title: "x" })).status).toBe(404);
      expect((await patch("not-a-uuid", { title: "x" })).status).toBe(404);
      expect(await wishRow(id)).toMatchObject({ title: "Bob's" });
    });
  });

  describe("status changes", () => {
    it("archives, fulfils and reopens", async () => {
      const id = await seedWish(alice);
      authAs(alice);
      for (const status of ["archived", "active", "fulfilled", "active", "archived", "fulfilled"] as const) {
        const res = await patch(id, { status });
        expect(res.status).toBe(200);
        expect((await wishRow(id)).status).toBe(status);
      }
    });

    it("is idempotent for a wish already in that status", async () => {
      const id = await seedWish(alice, { status: "fulfilled" });
      authAs(alice);
      expect((await patch(id, { status: "fulfilled" })).status).toBe(200);
      await patch(id, { status: "active" });
      expect((await patch(id, { status: "active" })).status).toBe(200);
    });

    it("refuses to archive a fulfilled wish with 409", async () => {
      const id = await seedWish(alice, { status: "fulfilled" });
      authAs(alice);
      const res = await patch(id, { status: "archived" });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "invalid_transition" });
      expect((await wishRow(id)).status).toBe("fulfilled");
    });

    it(`refuses to reopen a past wish at ${WISH_ACTIVE_LIMIT} active wishes`, async () => {
      await seedWishes(alice, WISH_ACTIVE_LIMIT);
      const id = await seedWish(alice, { status: "archived" });
      authAs(alice);
      const res = await patch(id, { status: "active" });
      expect(res.status).toBe(422);
      expect(await res.json()).toEqual({ error: "wish_limit_reached" });
      expect((await wishRow(id)).status).toBe("archived");
    });

    it("applies an edit sent with the status the wish already has, even at the limit", async () => {
      await seedWishes(alice, WISH_ACTIVE_LIMIT - 1);
      const active = await seedWish(alice);
      const fulfilled = await seedWish(alice, { status: "fulfilled" });
      authAs(alice);
      expect((await patch(active, { status: "active", title: "Still active" })).status).toBe(200);
      expect((await patch(fulfilled, { status: "fulfilled", title: "Done" })).status).toBe(200);
      expect((await wishRow(active)).title).toBe("Still active");
      expect((await wishRow(fulfilled)).title).toBe("Done");
    });
  });

  describe("delete", () => {
    it("deletes the wish with its reactions and comments, and nobody else's", async () => {
      const id = await seedWish(alice);
      const other = await seedWish(alice);
      authAs(bob);
      await react(id, "love");
      await comment(id, "Go for it");
      await react(other, "love");

      authAs(alice);
      expect((await app.request(`/api/wishes/${id}`, { method: "DELETE" })).status).toBe(200);
      expect(await wishRow(id)).toBeUndefined();
      expect(await db.select().from(reactions).where(eq(reactions.reactableId, id))).toEqual([]);
      expect(await db.select().from(comments).where(eq(comments.commentableId, id))).toEqual([]);
      expect(await db.select().from(reactions).where(eq(reactions.reactableId, other))).toHaveLength(1);
      expect((await app.request(`/api/wishes/${id}`, { method: "DELETE" })).status).toBe(404);
    });

    it("deleteWishesByAuthors removes the members' wishes and everything on them", async () => {
      const mine = await seedWish(alice);
      const bobs = await seedWish(bob);
      authAs(bob);
      await react(mine, "help");
      await comment(mine, "On it");
      authAs(alice);
      await react(bobs, "love");

      await deleteWishesByAuthors([alice]);
      expect(await db.select().from(wishes).where(eq(wishes.authorId, alice))).toEqual([]);
      expect(await db.select().from(reactions).where(eq(reactions.reactableId, mine))).toEqual([]);
      expect(await db.select().from(comments).where(eq(comments.commentableId, mine))).toEqual([]);
      // Alice's reaction on Bob's wish belongs to Bob's wish; it goes with her profile.
      expect(await db.select().from(reactions).where(eq(reactions.reactableId, bobs))).toHaveLength(1);
      expect(await wishRow(bobs)).toBeDefined();
    });
  });

  describe("discover", () => {
    type Discover = { wishes: (ListedWish & { authorId: string; authorDisplayName: string })[]; total: number };

    it("shows other listed members' active wishes, newest first, with their authors", async () => {
      const hidden = await createUser({ hidden: true });
      const deactivated = await createUser({ hidden: false, deactivatedAt: new Date() });
      const older = await seedWish(bob, { title: "older" });
      const newer = await seedWish(bob, { title: "newer" });
      const excluded = await Promise.all([
        seedWish(alice),
        seedWish(bob, { status: "archived" }),
        seedWish(bob, { status: "fulfilled" }),
        seedWish(hidden),
        seedWish(deactivated),
      ]);

      authAs(alice);
      const { wishes: found } = await json<Discover>(app.request("/api/wishes/discover"));
      const ids = found.map((w) => w.id);
      expect(ids.indexOf(newer)).toBeLessThan(ids.indexOf(older));
      expect(ids.indexOf(older)).toBeGreaterThanOrEqual(0);
      for (const id of excluded) expect(ids).not.toContain(id);
      expect(found.find((w) => w.id === newer)).toMatchObject({
        authorId: bob,
        authorDisplayName: "Bob Friend",
        reactionCount: 0,
        commentCount: 0,
      });
    });

    it("counts the total beyond the listing", async () => {
      authAs(alice);
      const before = (await json<Discover>(app.request("/api/wishes/discover"))).total;
      await seedWishes(bob, 2);
      await seedWish(alice);
      const after = (await json<Discover>(app.request("/api/wishes/discover"))).total;
      expect(after - before).toBe(2);
    });
  });

  describe("a member's profile wishes", () => {
    it("lists a listed member's active wishes only", async () => {
      const active = await seedWish(bob);
      await seedWish(bob, { status: "archived" });
      authAs(alice);
      const { wishes: found } = await json<{ wishes: ListedWish[] }>(app.request(`/api/members/${bob}/wishes`));
      expect(found.map((w) => w.id)).toEqual([active]);
    });

    it("404s for a hidden member and a malformed id", async () => {
      const hidden = await createUser({ hidden: true });
      await seedWish(hidden);
      authAs(alice);
      expect((await app.request(`/api/members/${hidden}/wishes`)).status).toBe(404);
      expect((await app.request("/api/members/nope/wishes")).status).toBe(404);
    });
  });

  describe("reactions", () => {
    it("toggles a reaction on and off, and reports counts and the viewer's own", async () => {
      const id = await seedWish(alice);
      const carol = await createUser({ hidden: false });

      authAs(bob);
      expect(await json(react(id, "love"))).toEqual({ added: true });
      await react(id, "help");
      authAs(carol);
      await react(id, "love");

      authAs(bob);
      expect(await json<Reactions>(app.request(`/api/wishes/${id}/reactions`))).toEqual({
        counts: { love: 2, me_too: 0, supportive: 0, help: 1 },
        mine: expect.arrayContaining(["love", "help"]),
      });
      expect(await json(react(id, "love"))).toEqual({ added: false });
      const after = await json<Reactions>(app.request(`/api/wishes/${id}/reactions`));
      expect(after.counts.love).toBe(1);
      expect(after.mine).toEqual(["help"]);

      authAs(alice);
      const { wishes: mine } = await json<{ wishes: ListedWish[] }>(app.request("/api/wishes"));
      expect(mine[0].reactionCount).toBe(2);
    });

    it("refuses a reaction on one's own wish with 403", async () => {
      const id = await seedWish(alice);
      authAs(alice);
      expect((await react(id, "love")).status).toBe(403);
    });

    it("404s a reaction on a past wish, an unknown wish and a malformed id; 400s an unknown key", async () => {
      const archived = await seedWish(alice, { status: "archived" });
      const active = await seedWish(alice);
      authAs(bob);
      expect((await react(archived, "love")).status).toBe(404);
      expect((await react(randomUUID(), "love")).status).toBe(404);
      expect((await react("nope", "love")).status).toBe(404);
      expect((await react(active, "thumbs_up")).status).toBe(400);
    });

    it("leaves out reactions from hidden members, except to the member themself", async () => {
      const id = await seedWish(alice);
      const shy = await createUser({ hidden: true });
      authAs(shy);
      await react(id, "supportive");

      expect((await json<Reactions>(app.request(`/api/wishes/${id}/reactions`))).counts.supportive).toBe(1);
      authAs(bob);
      expect((await json<Reactions>(app.request(`/api/wishes/${id}/reactions`))).counts.supportive).toBe(0);
      authAs(alice);
      expect((await json<{ wishes: ListedWish[] }>(app.request("/api/wishes"))).wishes[0].reactionCount).toBe(0);
    });
  });

  describe("comments", () => {
    it("posts trimmed comments and lists them oldest first, counted on the wish", async () => {
      const id = await seedWish(alice);
      authAs(bob);
      const res = await comment(id, "  First!  ");
      expect(res.status).toBe(201);
      expect((await json<{ comment: CommentRow }>(res)).comment).toMatchObject({ body: "First!", authorId: bob });
      authAs(alice);
      await comment(id, "Thanks");

      const { comments: list } = await json<{ comments: CommentRow[] }>(app.request(`/api/wishes/${id}/comments`));
      expect(list.map((c) => c.body)).toEqual(["First!", "Thanks"]);
      expect(list[0]).toMatchObject({ authorId: bob, authorDisplayName: "Bob Friend" });
      const { wishes: mine } = await json<{ wishes: ListedWish[] }>(app.request("/api/wishes"));
      expect(mine[0].commentCount).toBe(2);
    });

    it("400s an empty or too-long comment", async () => {
      const id = await seedWish(alice);
      authAs(bob);
      expect((await comment(id, "   ")).status).toBe(400);
      expect((await comment(id, "x".repeat(WISH_COMMENT_MAX + 1))).status).toBe(400);
    });

    it("keeps a past wish's comments readable but closed to new ones", async () => {
      const id = await seedWish(alice);
      authAs(bob);
      await comment(id, "Before it closed");
      await db.update(wishes).set({ status: "fulfilled" }).where(eq(wishes.id, id));

      expect((await comment(id, "Too late")).status).toBe(404);
      const { comments: list } = await json<{ comments: CommentRow[] }>(app.request(`/api/wishes/${id}/comments`));
      expect(list.map((c) => c.body)).toEqual(["Before it closed"]);
    });

    it("lets only the author delete a comment, and only through its own wish", async () => {
      const id = await seedWish(alice);
      const otherWish = await seedWish(alice);
      authAs(bob);
      const { comment: posted } = await json<{ comment: CommentRow }>(comment(id, "Mine"));
      const url = (wishId: string) => `/api/wishes/${wishId}/comments/${posted.id}`;

      authAs(alice);
      expect((await app.request(url(id), { method: "DELETE" })).status).toBe(404);
      authAs(bob);
      expect((await app.request(url(otherWish), { method: "DELETE" })).status).toBe(404);
      expect((await app.request(`/api/wishes/${id}/comments/nope`, { method: "DELETE" })).status).toBe(404);
      expect(await db.select().from(comments).where(eq(comments.id, posted.id))).toHaveLength(1);

      expect((await app.request(url(id), { method: "DELETE" })).status).toBe(200);
      expect(await db.select().from(comments).where(eq(comments.id, posted.id))).toEqual([]);
    });

    it("hides a hidden member's comments from others, but not from the member themself", async () => {
      const id = await seedWish(alice);
      const shy = await createUser({ hidden: true });
      authAs(shy);
      await comment(id, "Quietly cheering");

      const own = await json<{ comments: CommentRow[] }>(app.request(`/api/wishes/${id}/comments`));
      expect(own.comments).toHaveLength(1);
      authAs(bob);
      expect((await json<{ comments: CommentRow[] }>(app.request(`/api/wishes/${id}/comments`))).comments).toEqual([]);
    });
  });

  describe("a hidden or deactivated author's wish", () => {
    it("is a 404 to others for reactions and comments, but stays open to its author", async () => {
      const shy = await createUser({ hidden: true });
      const gone = await createUser({ hidden: false, deactivatedAt: new Date() });
      const shyWish = await seedWish(shy);
      const goneWish = await seedWish(gone);

      authAs(bob);
      for (const id of [shyWish, goneWish]) {
        expect((await app.request(`/api/wishes/${id}/reactions`)).status).toBe(404);
        expect((await app.request(`/api/wishes/${id}/comments`)).status).toBe(404);
        expect((await react(id, "love")).status).toBe(404);
        expect((await comment(id, "hello?")).status).toBe(404);
      }

      authAs(shy);
      expect((await app.request(`/api/wishes/${shyWish}/reactions`)).status).toBe(200);
      expect((await comment(shyWish, "a note to self")).status).toBe(201);
      const stored = await db
        .select()
        .from(comments)
        .where(and(eq(comments.commentableId, shyWish), inArray(comments.authorId, [shy])));
      expect(stored).toHaveLength(1);
    });
  });
});
