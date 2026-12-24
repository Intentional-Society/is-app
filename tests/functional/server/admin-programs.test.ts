import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

import app from "@/server/api";
import { db } from "@/server/db";
import { profilePrograms, programs } from "@/server/schema";

import { authAs, cleanup, createProgram, createUser, jsonInit, trackProgram, uniqueSlug } from "./helpers";

const programRow = async (id: string) => (await db.select().from(programs).where(eq(programs.id, id)))[0];
const membershipRows = (programId: string) =>
  db.select().from(profilePrograms).where(eq(profilePrograms.programId, programId));

describe("Admin programs API", () => {
  let admin: string;
  let nonAdmin: string;
  let member: string;

  // A program seeded directly. The slug defaults to a random value so
  // independent seeds never collide; pass an explicit slug when a test
  // needs to exercise the slug uniqueness check.
  const seedProgram = (name: string, slug?: string) => createProgram({ name, slug });
  const enroll = (programId: string, leftAt: Date | null = null) =>
    db.insert(profilePrograms).values({ profileId: member, programId, leftAt });

  beforeEach(async () => {
    admin = await createUser({ isAdmin: true });
    nonAdmin = await createUser();
    member = await createUser({ displayName: "Morgan Member" });
  });

  afterEach(cleanup);

  describe("GET /api/admin/programs", () => {
    it("lists programs with member counts for an admin", async () => {
      const programId = await seedProgram("Listed Program");
      await enroll(programId);

      authAs(admin);
      const res = await app.request("/api/admin/programs");
      expect(res.status).toBe(200);

      const body = (await res.json()) as { programs: Array<{ id: string; memberCount: number }> };
      expect(body.programs.find((p) => p.id === programId)?.memberCount).toBe(1);
    });

    it("returns 404 for a non-admin", async () => {
      authAs(nonAdmin);
      expect((await app.request("/api/admin/programs")).status).toBe(404);
    });

    it("includes archived programs, and new programs start with signups closed", async () => {
      const liveId = await seedProgram("Live Program");
      const archivedId = await seedProgram("Archived Program");
      await db.update(programs).set({ archivedAt: sql`now()` }).where(eq(programs.id, archivedId));

      authAs(admin);
      const res = await app.request("/api/admin/programs");
      const body = (await res.json()) as {
        programs: Array<{ id: string; archivedAt: string | null; signupsOpen: boolean }>;
      };

      const live = body.programs.find((p) => p.id === liveId);
      const archived = body.programs.find((p) => p.id === archivedId);
      expect(archived).toBeDefined();
      expect(archived?.archivedAt).not.toBeNull();
      expect(live?.archivedAt).toBeNull();
      expect(live?.signupsOpen).toBe(false);
    });
  });

  describe("POST /api/admin/programs", () => {
    const post = (body: unknown) => app.request("/api/admin/programs", jsonInit("POST", body));

    it("stores the name and slug as separate, admin-chosen values", async () => {
      authAs(admin);
      const slug = uniqueSlug("dw");
      const res = await post({ name: "Deep Work Cohort", slug, description: "Focus time." });
      expect(res.status).toBe(201);

      const body = (await res.json()) as { program: { id: string; slug: string; name: string } };
      trackProgram(body.program.id);
      expect(body.program).toMatchObject({ name: "Deep Work Cohort", slug });
    });

    it.each([
      ["a blank name", { name: "   ", slug: "blank-name" }],
      ["a missing slug", { name: "No Slug Program" }],
      ["a slug with invalid characters", { name: "Bad Slug Program", slug: "Not A Slug!" }],
    ])("rejects %s with 400", async (_label, body) => {
      authAs(admin);
      expect((await post(body)).status).toBe(400);
    });

    it("returns 409 when the slug collides with an existing program", async () => {
      authAs(admin);
      const slug = uniqueSlug("mentorship");
      const first = await post({ name: "Mentorship", slug });
      trackProgram(((await first.json()) as { program: { id: string } }).program.id);

      const second = await post({ name: "Mentorship Two", slug });
      expect(second.status).toBe(409);
      expect(await second.json()).toEqual({ error: "slug_conflict" });
    });

    it("returns 404 for a non-admin", async () => {
      authAs(nonAdmin);
      expect((await post({ name: "Should Not Exist", slug: "should-not-exist" })).status).toBe(404);
    });
  });

  describe("GET /api/admin/programs/:id", () => {
    it("returns program detail with its participants", async () => {
      const programId = await seedProgram("Detailed Program");
      await enroll(programId);

      authAs(admin);
      const res = await app.request(`/api/admin/programs/${programId}`);
      expect(res.status).toBe(200);

      const body = (await res.json()) as {
        program: { id: string; participants: Array<{ id: string; displayName: string | null }> };
      };
      expect(body.program.id).toBe(programId);
      expect(body.program.participants).toHaveLength(1);
      expect(body.program.participants[0]).toMatchObject({ id: member, displayName: "Morgan Member" });
    });

    it("returns 404 for a non-existent program", async () => {
      authAs(admin);
      expect((await app.request(`/api/admin/programs/${randomUUID()}`)).status).toBe(404);
    });
  });

  describe("PATCH /api/admin/programs/:id", () => {
    const patch = (id: string, body: unknown) => app.request(`/api/admin/programs/${id}`, jsonInit("PATCH", body));

    it("updates name, slug, and description independently", async () => {
      const programId = await seedProgram("Old Name");
      const slug = uniqueSlug("renamed");

      authAs(admin);
      const res = await patch(programId, { name: "New Name", slug, description: "Updated." });
      expect(res.status).toBe(200);
      expect(await programRow(programId)).toMatchObject({
        name: "New Name",
        slug,
        description: "Updated.",
      });
    });

    it("rejects a slug with invalid characters with 400", async () => {
      const programId = await seedProgram("Slug Validation Program");
      authAs(admin);
      expect((await patch(programId, { slug: "Has Spaces" })).status).toBe(400);
    });

    it("returns 409 when a new slug collides with another program's slug", async () => {
      const taken = uniqueSlug("taken");
      await seedProgram("Slug Holder", taken);
      const programId = await seedProgram("Slug Mover");
      authAs(admin);
      expect((await patch(programId, { slug: taken })).status).toBe(409);
    });

    it("returns 404 for a non-existent program", async () => {
      authAs(admin);
      expect((await patch(randomUUID(), { name: "Whatever" })).status).toBe(404);
    });

    it("archives and unarchives via the boolean toggle, stamping archived_at", async () => {
      const programId = await seedProgram("Archivable Program");
      authAs(admin);

      expect((await patch(programId, { archived: true })).status).toBe(200);
      expect((await programRow(programId)).archivedAt).not.toBeNull();

      expect((await patch(programId, { archived: false })).status).toBe(200);
      expect((await programRow(programId)).archivedAt).toBeNull();
    });

    it("opens and closes signups via the signupsOpen boolean", async () => {
      // New programs default to signups closed — flip open, then closed
      // again to exercise both directions.
      const programId = await seedProgram("Toggleable Signups Program");
      authAs(admin);

      expect((await patch(programId, { signupsOpen: true })).status).toBe(200);
      expect((await programRow(programId)).signupsOpen).toBe(true);

      expect((await patch(programId, { signupsOpen: false })).status).toBe(200);
      expect((await programRow(programId)).signupsOpen).toBe(false);
    });

    it("rejects a non-boolean archived or signupsOpen with 400", async () => {
      const programId = await seedProgram("Type Strict Program");
      authAs(admin);
      expect((await patch(programId, { archived: "yes" })).status).toBe(400);
      expect((await patch(programId, { signupsOpen: 1 })).status).toBe(400);
    });

    it("sets buttondownTag from a non-empty string and back to null via null", async () => {
      const programId = await seedProgram("Buttondown Tag Program");
      authAs(admin);

      expect((await patch(programId, { buttondownTag: "weekly-updates" })).status).toBe(200);
      expect((await programRow(programId)).buttondownTag).toBe("weekly-updates");

      expect((await patch(programId, { buttondownTag: null })).status).toBe(200);
      expect((await programRow(programId)).buttondownTag).toBeNull();
    });

    it("normalizes an empty buttondownTag string to null (the 'unset' state)", async () => {
      const programId = await createProgram({ name: "Buttondown Tag Blank Program", buttondownTag: "old-tag" });
      authAs(admin);
      expect((await patch(programId, { buttondownTag: "   " })).status).toBe(200);
      expect((await programRow(programId)).buttondownTag).toBeNull();
    });

    it("rejects a non-string non-null buttondownTag with 400", async () => {
      const programId = await seedProgram("Buttondown Tag Type Strict Program");
      authAs(admin);
      expect((await patch(programId, { buttondownTag: 42 })).status).toBe(400);
    });
  });

  describe("DELETE /api/admin/programs/:id", () => {
    const del = (id: string) => app.request(`/api/admin/programs/${id}`, { method: "DELETE" });

    it("deletes a program that has no participants", async () => {
      const programId = await seedProgram("Disposable Program");
      authAs(admin);
      expect((await del(programId)).status).toBe(200);
      expect(await programRow(programId)).toBeUndefined();
    });

    it("returns 409 and leaves the program intact when it has participants", async () => {
      const programId = await seedProgram("Occupied Program");
      await enroll(programId);

      authAs(admin);
      const res = await del(programId);
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "has_participants" });

      // The program and the enrollment both survive a rejected delete.
      expect(await programRow(programId)).toBeDefined();
      expect(await membershipRows(programId)).toHaveLength(1);
    });

    it("deletes a program whose only members have already left", async () => {
      // Past memberships shouldn't block deletion — only currently-
      // joined ones do. The FK cascade cleans up the history rows.
      const programId = await seedProgram("Vacated Program");
      await enroll(programId, new Date());

      authAs(admin);
      expect((await del(programId)).status).toBe(200);
      expect(await programRow(programId)).toBeUndefined();
    });

    it("returns 404 for a non-existent program", async () => {
      authAs(admin);
      expect((await del(randomUUID())).status).toBe(404);
    });

    it("returns 404 for a non-admin, before any delete runs", async () => {
      const programId = await seedProgram("Guarded Delete Program");
      authAs(nonAdmin);
      expect((await del(programId)).status).toBe(404);
      expect(await programRow(programId)).toBeDefined();
    });
  });

  describe("participants", () => {
    const add = (programId: string, profileId: string) =>
      app.request(`/api/admin/programs/${programId}/participants`, jsonInit("POST", { profileId }));
    const remove = (programId: string) =>
      app.request(`/api/admin/programs/${programId}/participants/${member}`, { method: "DELETE" });

    it("adds a participant", async () => {
      const programId = await seedProgram("Joinable Program");
      authAs(admin);
      expect((await add(programId, member)).status).toBe(200);

      const rows = await membershipRows(programId);
      expect(rows.map((r) => r.profileId)).toEqual([member]);
    });

    it("returns 409 when the member is already a participant", async () => {
      const programId = await seedProgram("Already Joined Program");
      await enroll(programId);

      authAs(admin);
      const res = await add(programId, member);
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "already_member" });
    });

    it("returns 404 when the profile does not exist", async () => {
      const programId = await seedProgram("Phantom Member Program");
      authAs(admin);
      const res = await add(programId, randomUUID());
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "profile_not_found" });
    });

    it("returns 404 when the program does not exist", async () => {
      authAs(admin);
      const res = await add(randomUUID(), member);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "program_not_found" });
    });

    it("soft-removes a participant by stamping left_at", async () => {
      const programId = await seedProgram("Removable Program");
      await enroll(programId);

      authAs(admin);
      expect((await remove(programId)).status).toBe(200);

      // The row still exists but is marked left so the original
      // assignedAt is available for any future re-add.
      const rows = await membershipRows(programId);
      expect(rows).toHaveLength(1);
      expect(rows[0].leftAt).not.toBeNull();
    });

    it("re-adding a previously-left member restores membership and preserves the original assignedAt", async () => {
      const programId = await seedProgram("Re-Addable Program");
      await enroll(programId);
      const [original] = await membershipRows(programId);

      authAs(admin);
      expect((await remove(programId)).status).toBe(200);
      // Re-add — the existing row's leftAt clears, assignedAt is unchanged.
      expect((await add(programId, member)).status).toBe(200);

      const [after] = await membershipRows(programId);
      expect(after.leftAt).toBeNull();
      expect(after.assignedAt.getTime()).toBe(original.assignedAt.getTime());
    });

    it("returns 404 when the member is not a participant", async () => {
      const programId = await seedProgram("Empty Program");
      authAs(admin);
      expect((await remove(programId)).status).toBe(404);
    });

    it("returns 404 for a non-admin", async () => {
      const programId = await seedProgram("Guarded Program");
      await enroll(programId);
      authAs(nonAdmin);
      expect((await remove(programId)).status).toBe(404);
    });
  });
});
