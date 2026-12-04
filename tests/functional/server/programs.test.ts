import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

// ESM module namespaces aren't configurable, so vi.spyOn on the
// @sentry/nextjs export fails. Mocking the module up front lets the
// missing-program test assert on calls to captureException.
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  flush: vi.fn().mockResolvedValue(true),
}));

import { captureException as Sentry_captureException } from "@sentry/nextjs";

import app from "@/server/api";
import { db } from "@/server/db";
import { autoSubscribeNewMember } from "@/server/programs";
import { profilePrograms, programs } from "@/server/schema";

import { authAs, cleanup, createProgram, createUser, ensureWeeklyProgram } from "./helpers";

type ListedProgram = { id: string; memberCount: number; joined: boolean; joinedAt: string | null };

afterEach(cleanup);

describe("Programs API", () => {
  let userId: string;
  let programId: string;
  let slug: string;

  const join = () => app.request(`/api/programs/${programId}/join`, { method: "POST" });
  const leave = () => app.request(`/api/programs/${programId}/leave`, { method: "POST" });
  const enroll = (leftAt: Date | null = null) =>
    db.insert(profilePrograms).values({ profileId: userId, programId, leftAt });
  const archive = () => db.update(programs).set({ archivedAt: sql`now()` }).where(eq(programs.id, programId));
  const listed = async (): Promise<ListedProgram | undefined> =>
    ((await (await app.request("/api/programs")).json()) as { programs: ListedProgram[] }).programs.find(
      (p) => p.id === programId,
    );
  const membership = async () =>
    (
      await db
        .select()
        .from(profilePrograms)
        .where(and(eq(profilePrograms.profileId, userId), eq(profilePrograms.programId, programId)))
    )[0];

  beforeEach(async () => {
    userId = await createUser();
    slug = `test-program-${randomUUID().slice(0, 8)}`;
    // Tests exercising the member-facing join path need signups open; the
    // closed-by-default policy is exercised by a dedicated test.
    programId = await createProgram({ slug, description: "A program for testing.", signupsOpen: true });
    authAs(userId);
  });

  describe("GET /api/programs", () => {
    it("returns programs with membership status and member count", async () => {
      const res = await app.request("/api/programs");
      expect(res.status).toBe(200);
      expect((await res.json()).programs).toContainEqual(
        expect.objectContaining({
          id: programId,
          name: "Test Program",
          description: "A program for testing.",
          signupsOpen: true,
          memberCount: 0,
          joined: false,
          joinedAt: null,
        }),
      );
    });

    it("reflects joined status after joining", async () => {
      await enroll();
      const program = await listed();
      expect(program).toMatchObject({ joined: true, memberCount: 1 });
      expect(program?.joinedAt).toBeTruthy();
    });

    it("hides archived programs from the member listing", async () => {
      await archive();
      expect(await listed()).toBeUndefined();
    });

    it("caps the facepile at 5 even when a program has more members", async () => {
      // Six current members; the card shows at most 5 faces (and the
      // server caps before signing so it never signs the other one — #424).
      for (let i = 0; i < 6; i++) {
        await db
          .insert(profilePrograms)
          .values({ profileId: await createUser({ displayName: `Member ${i}` }), programId });
      }
      const program = (await listed()) as ListedProgram & { memberAvatars: unknown[] };
      expect(program.memberCount).toBe(6);
      expect(program.memberAvatars).toHaveLength(5);
    });

    it("member count and joined flag ignore left rows", async () => {
      await enroll(new Date());
      expect(await listed()).toMatchObject({ memberCount: 0, joined: false, joinedAt: null });
    });
  });

  describe("POST /api/programs/:id/join", () => {
    it("joins a program successfully", async () => {
      const res = await join();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(await membership()).toBeTruthy();
    });

    it("returns 409 when already joined", async () => {
      expect((await join()).status).toBe(200);
      const res = await join();
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "already_joined" });
    });

    it.each([
      ["a non-existent program", randomUUID()],
      ["an invalid UUID", "not-a-uuid"],
    ])("returns 404 for %s", async (_label, id) => {
      const res = await app.request(`/api/programs/${id}/join`, { method: "POST" });
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    });

    it("returns 409 signups_closed when the program has signups disabled", async () => {
      await db.update(programs).set({ signupsOpen: false }).where(eq(programs.id, programId));
      const res = await join();
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "signups_closed" });
      expect(await membership()).toBeUndefined();
    });

    it("returns 404 when the program is archived", async () => {
      await archive();
      const res = await join();
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    });
  });

  describe("POST /api/programs/:id/leave", () => {
    it("leaves a program by stamping left_at (soft delete)", async () => {
      await enroll();
      const res = await leave();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      // Row survives — leftAt stamps the soft delete.
      expect((await membership()).leftAt).not.toBeNull();
    });

    it("returns 404 when not a member", async () => {
      const res = await leave();
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    });

    it("returns 404 on a double-leave (idempotent past the first)", async () => {
      await enroll();
      expect((await leave()).status).toBe(200);
      expect((await leave()).status).toBe(404);
    });
  });

  it("keeps the original assigned_at across a join → leave → rejoin cycle", async () => {
    expect((await join()).status).toBe(200);
    const { assignedAt, leftAt } = await membership();
    expect(assignedAt).toBeInstanceOf(Date);
    expect(leftAt).toBeNull();

    // Leave — soft delete stamps leftAt, row persists with same assignedAt.
    expect((await leave()).status).toBe(200);
    const afterLeave = await membership();
    expect(afterLeave.leftAt).not.toBeNull();
    expect(afterLeave.assignedAt.getTime()).toBe(assignedAt.getTime());

    // Rejoin — leftAt clears, assignedAt is unchanged.
    expect((await join()).status).toBe(200);
    const afterRejoin = await membership();
    expect(afterRejoin.leftAt).toBeNull();
    expect(afterRejoin.assignedAt.getTime()).toBe(assignedAt.getTime());

    // GET /programs surfaces the original date as joinedAt.
    const program = await listed();
    expect(program?.joined).toBe(true);
    expect(new Date(program?.joinedAt ?? 0).getTime()).toBe(assignedAt.getTime());
  });

  describe("GET /api/programs/by-slug/:slug", () => {
    type Detail = {
      program: {
        id: string;
        slug: string;
        memberCount: number;
        joined: boolean;
        joinedAt: string | null;
        members: { id: string }[];
      };
    };
    const detail = () => app.request(`/api/programs/by-slug/${slug}`);

    it("returns program detail keyed by slug with members and viewer's joined flag", async () => {
      await enroll();
      const res = await detail();
      expect(res.status).toBe(200);
      const { program } = (await res.json()) as Detail;
      expect(program).toMatchObject({ id: programId, slug, signupsOpen: true, memberCount: 1, joined: true });
      expect(program.joinedAt).toBeTruthy();
      expect(program.members.map((m) => m.id)).toEqual([userId]);
    });

    it("excludes members who have left from the members array", async () => {
      await enroll(new Date());
      const { program } = (await (await detail()).json()) as Detail;
      expect(program).toMatchObject({ members: [], memberCount: 0, joined: false });
    });

    it("returns 404 for an archived program", async () => {
      await archive();
      expect((await detail()).status).toBe(404);
    });

    it("returns 404 for an unknown slug", async () => {
      expect((await app.request("/api/programs/by-slug/does-not-exist")).status).toBe(404);
    });
  });
});

describe("autoSubscribeNewMember", () => {
  let userId: string;
  let weeklyProgramId: string;
  const memberships = () => db.select().from(profilePrograms).where(eq(profilePrograms.profileId, userId));

  beforeEach(async () => {
    userId = await createUser();
    weeklyProgramId = await ensureWeeklyProgram();
  });

  it("inserts a membership row for the auto-subscribe program, once across repeated calls", async () => {
    await autoSubscribeNewMember(userId);
    await autoSubscribeNewMember(userId);
    expect((await memberships()).map((r) => r.programId)).toEqual([weeklyProgramId]);
  });

  it("does not throw or re-subscribe when the program is missing — captures to Sentry instead", async () => {
    // The program's row is shared with every test file running in
    // parallel, so it stays in place: the function's lookup, its first
    // db.select, is stubbed to find nothing.
    const lookup = vi.spyOn(db, "select").mockReturnValueOnce({
      from: () => ({ where: () => Promise.resolve([]) }),
    } as unknown as ReturnType<typeof db.select>);
    const captureMock = vi.mocked(Sentry_captureException);
    captureMock.mockClear();

    try {
      await expect(autoSubscribeNewMember(userId)).resolves.toBeUndefined();
      expect(lookup).toHaveBeenCalledOnce();
    } finally {
      lookup.mockRestore();
    }

    expect(captureMock).toHaveBeenCalledOnce();
    const arg = captureMock.mock.calls[0][0];
    expect(arg).toBeInstanceOf(Error);
    expect((arg as Error).message).toMatch(/weekly-web-updates/);
    expect(await memberships()).toHaveLength(0);
  });
});
