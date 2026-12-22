import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

vi.mock(import("@/server/iv/access"), { spy: true });

import app from "@/server/api";
import { db } from "@/server/db";
import { comments, ivEntities, ivProfileExtensions, profilePrograms } from "@/server/schema";

import { authAs, cleanup, createUser, jsonInit } from "./helpers";
import { createIVProgram, resetIVProgram } from "./iv-helpers";

type ListedComment = { id: string; parentCommentId: string | null; body: string };

describe("IV comments in the shared comments table", () => {
  let programId: string;
  let participant: string;
  let entityId: string;

  const createEntity = async (title: string) =>
    (
      await db
        .insert(ivEntities)
        .values({
          programId,
          entityType: "fund",
          slug: `fund-${randomUUID().slice(0, 8)}`,
          title,
          stage: "active",
          visibleTo: [`program:${programId}`],
        })
        .returning({ id: ivEntities.id })
    )[0].id;
  const joinIV = async (displayName: string, ivRole?: "admin") => {
    const id = await createUser({ displayName });
    await db.insert(profilePrograms).values({ profileId: id, programId });
    if (ivRole) await db.insert(ivProfileExtensions).values({ profileId: id, programId, ivRole });
    return id;
  };
  const list = async () => {
    const res = await app.request(`/api/iv/comments?targetType=entity&targetId=${entityId}`);
    expect(res.status).toBe(200);
    return ((await res.json()) as { comments: ListedComment[] }).comments;
  };
  const post = (
    body: string,
    { targetId = entityId, parentCommentId }: { targetId?: string; parentCommentId?: string } = {},
  ) => app.request("/api/iv/comments", jsonInit("POST", { targetType: "entity", targetId, body, parentCommentId }));
  const postOk = async (body: string, parentCommentId?: string) => {
    const res = await post(body, { parentCommentId });
    expect(res.status).toBe(201);
    return ((await res.json()) as { id: string }).id;
  };
  const remove = (id: string) => app.request(`/api/iv/comments/${id}`, { method: "DELETE" });

  beforeEach(async () => {
    programId = (await createIVProgram("IV Comments Test")).id;
    participant = await joinIV("IV Commenter");
    entityId = await createEntity("Commented Fund");
    authAs(participant);
  });

  afterEach(async () => {
    resetIVProgram();
    await cleanup();
  });

  it("stores comments and replies against the entity's table and lists them", async () => {
    const parentId = await postOk("A question");
    const replyId = await postOk("An answer", parentId);

    expect(await list()).toMatchObject([
      { id: parentId, parentCommentId: null, body: "A question" },
      { id: replyId, parentCommentId: parentId, body: "An answer" },
    ]);
    const [row] = await db.select().from(comments).where(eq(comments.id, replyId));
    expect(row).toMatchObject({ commentableType: "iv_entities", commentableId: entityId, parentCommentId: parentId });
  });

  it("deletes a comment together with its replies", async () => {
    const parentId = await postOk("A question");
    await postOk("An answer", parentId);

    expect((await remove(parentId)).status).toBe(200);
    expect(await list()).toEqual([]);
  });

  // commentable_id is unique only per commentable_type, so a wish comment can
  // carry the entity's id.
  it("keeps a comment on another resource with the same id out of IV", async () => {
    const [{ id: wishCommentId }] = await db
      .insert(comments)
      .values({ commentableType: "wishes", commentableId: entityId, authorId: participant, body: "On a wish" })
      .returning({ id: comments.id });

    expect(await list()).toEqual([]);
    expect((await post("A reply", { parentCommentId: wishCommentId })).status).toBe(404);
    expect((await remove(wishCommentId)).status).toBe(404);
    expect(await db.select().from(comments).where(eq(comments.id, wishCommentId))).toHaveLength(1);
  });

  it("rejects a reply whose parent is on another target", async () => {
    const otherEntityId = await createEntity("Other Fund");
    const res = await post("Elsewhere", { targetId: otherEntityId });
    const otherParentId = ((await res.json()) as { id: string }).id;

    expect((await post("A reply", { parentCommentId: otherParentId })).status).toBe(404);
  });

  it("lets only participants comment", async () => {
    authAs(await createUser({ displayName: "IS Member" }));
    expect((await post("Hello")).status).toBe(403);
  });

  it("lets a participant delete only their own comments, and an IV admin delete any", async () => {
    const commentId = await postOk("Mine");

    authAs(await joinIV("Other IVer"));
    expect((await remove(commentId)).status).toBe(403);

    authAs(await joinIV("IV Admin", "admin"));
    expect((await remove(commentId)).status).toBe(200);
    expect(await list()).toEqual([]);
  });
});
