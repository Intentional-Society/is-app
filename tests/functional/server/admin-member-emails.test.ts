import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

import app from "@/server/api";
import { db } from "@/server/db";
import { E2E_ACCOUNTS, E2E_EMAILS } from "@/server/e2e-accounts";
import { profilePrograms, profiles } from "@/server/schema";

import { authAs, cleanup, createProgram, createUser, insertAuthUser } from "./helpers";

const emailOf = (id: string) => `${id}@testfake.local`;

let admin: string;
let active: string;
let hiddenMember: string;
let deactivated: string;
// The seeded e2e account may already exist (dev DBs run the e2e seed script;
// fresh CI DBs don't), so create it only when absent and clean up only what
// this run created.
let e2eId: string;
let e2eUserCreated = false;
let e2eProfileCreated = false;

beforeEach(async () => {
  admin = await createUser({ isAdmin: true });
  active = await createUser();
  hiddenMember = await createUser({ hidden: true });
  deactivated = await createUser({ deactivatedAt: new Date() });

  const existing = (await db.execute(
    sql`SELECT id FROM auth.users WHERE email = ${E2E_ACCOUNTS.regular}`,
  )) as unknown as { id: string }[];
  e2eId = existing[0]?.id ?? randomUUID();
  if (existing.length === 0) {
    await insertAuthUser(e2eId, E2E_ACCOUNTS.regular);
    e2eUserCreated = true;
  }
  if ((await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, e2eId))).length === 0) {
    await db.insert(profiles).values({ id: e2eId });
    e2eProfileCreated = true;
  }
});

afterEach(async () => {
  // Programs go first in cleanup(), cascading the shared e2e account's
  // memberships, so it needs no explicit membership cleanup.
  await cleanup();
  if (e2eProfileCreated) await db.delete(profiles).where(eq(profiles.id, e2eId));
  if (e2eUserCreated) await db.execute(sql`DELETE FROM auth.users WHERE id = ${e2eId}::uuid`);
  e2eUserCreated = false;
  e2eProfileCreated = false;
});

const expectNoExcluded = (emails: string[], excluded: string[]) => {
  for (const email of [...excluded.map(emailOf), ...E2E_EMAILS]) expect(emails).not.toContain(email);
};

describe("GET /api/admin/member-emails", () => {
  it("returns active member emails sorted, excluding hidden, deactivated, and e2e accounts", async () => {
    authAs(admin);
    const res = await app.request("/api/admin/member-emails");
    expect(res.status).toBe(200);
    const { emails } = (await res.json()) as { emails: string[] };

    // Other test files seed users concurrently, so assert on this
    // test's fixtures only — filtering preserves relative order.
    const fixtureEmails = [admin, active, hiddenMember, deactivated].map(emailOf);
    expect(emails.filter((e) => fixtureEmails.includes(e))).toEqual([emailOf(admin), emailOf(active)].sort());
    expectNoExcluded(emails, [hiddenMember, deactivated]);
  });

  it("returns 404 for an authenticated non-admin", async () => {
    authAs(active);
    const res = await app.request("/api/admin/member-emails");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("returns 401 when no session is present", async () => {
    authAs(null);
    expect((await app.request("/api/admin/member-emails")).status).toBe(401);
  });
});

describe("GET /api/admin/programs/:id/participant-emails", () => {
  let leftMember: string;
  let otherProgramMember: string;
  let programId: string;

  const join = (profileId: string, programId: string, leftAt: Date | null = null) =>
    db.insert(profilePrograms).values({ profileId, programId, leftAt });
  const emailsUrl = (id: string) => `/api/admin/programs/${id}/participant-emails`;

  beforeEach(async () => {
    leftMember = await createUser();
    otherProgramMember = await createUser();
    programId = await createProgram();
    const otherProgramId = await createProgram();
    // Active, non-excluded participant — the only one that should appear.
    await join(active, programId);
    // Excluded by profile state.
    await join(hiddenMember, programId);
    await join(deactivated, programId);
    await join(e2eId, programId);
    // Past member of this program (left_at set) — excluded.
    await join(leftMember, programId, new Date());
    // Active member of a different program — excluded from this one.
    await join(otherProgramMember, otherProgramId);
  });

  it("returns only this program's active, mailable participants", async () => {
    authAs(admin);
    const res = await app.request(emailsUrl(programId));
    expect(res.status).toBe(200);
    const { emails } = (await res.json()) as { emails: string[] };

    // Program-scoped fixtures are unique to this run, so the list is exact.
    expect(emails).toEqual([emailOf(active)]);
    expectNoExcluded(emails, [hiddenMember, deactivated, leftMember, otherProgramMember]);
  });

  it("returns an empty list for an unknown program id", async () => {
    authAs(admin);
    const res = await app.request(emailsUrl(randomUUID()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ emails: [] });
  });

  it("returns 404 for an authenticated non-admin", async () => {
    authAs(active);
    const res = await app.request(emailsUrl(programId));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("returns 401 when no session is present", async () => {
    authAs(null);
    expect((await app.request(emailsUrl(programId))).status).toBe(401);
  });
});
