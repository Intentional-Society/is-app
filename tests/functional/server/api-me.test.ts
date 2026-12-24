import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

// Observes the auth metadata sync; the test users aren't GoTrue accounts.
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    auth: { admin: { updateUserById: vi.fn().mockResolvedValue({ data: {}, error: null }) } },
  },
}));

// Observes PUT /me's Buttondown hooks. Without a key the real ones no-op too.
vi.mock("@/server/buttondown-runner", () => ({
  runButtondownSyncForServer: vi.fn().mockResolvedValue({ status: "skipped", reason: "api_key_missing" }),
  runFirstProfileSaveForServer: vi.fn().mockResolvedValue(undefined),
  runProfileResyncForServer: vi.fn().mockResolvedValue(undefined),
}));

vi.mock(import("@/server/iv/access"), { spy: true });

import { captureException as Sentry_captureException } from "@sentry/nextjs";
import { AuthError } from "@supabase/supabase-js";

import { toSlug } from "@/lib/slug";
import { supabaseAdmin } from "@/lib/supabase/admin";
import app from "@/server/api";
import { runFirstProfileSaveForServer, runProfileResyncForServer } from "@/server/buttondown-runner";
import { db } from "@/server/db";
import { resolveIVProgram } from "@/server/iv/access";
import { profilePrograms, profiles } from "@/server/schema";

import { authAs, cleanup, createUser, deleteUsersAndProfiles, fakeUser, insertAuthUser, jsonInit } from "./helpers";
import { createIVProgram, resetIVProgram } from "./iv-helpers";

const mockUpdateUserById = vi.mocked(supabaseAdmin.auth.admin.updateUserById);
const mockCaptureException = vi.mocked(Sentry_captureException);
const mockResync = vi.mocked(runProfileResyncForServer);
const mockFirstSave = vi.mocked(runFirstProfileSaveForServer);

// Unique per run, since derived slugs are globally unique across parallel
// files. The trailing letter stops nextSlug incrementing a trailing number
// instead of appending the -2 the permutation tests expect.
const TEST_DISPLAY_NAME = `Test User ${randomUUID().slice(0, 8)}z`;

// Every test signs in as a fresh auth user with no profile row; a describe
// that needs one inserts it.
let testUserId: string;
const signInAs = (overrides: Parameters<typeof fakeUser>[1] = {}) =>
  authAs(fakeUser(testUserId, { user_metadata: { displayName: TEST_DISPLAY_NAME }, ...overrides }));
const insertProfile = (values: Omit<typeof profiles.$inferInsert, "id"> = {}) =>
  db.insert(profiles).values({ id: testUserId, ...values });
const profileRow = async () => (await db.select().from(profiles).where(eq(profiles.id, testUserId)))[0];
const putMe = (body: unknown) => app.request("/api/me", jsonInit("PUT", body));
const recentlyStamped = (date: Date | null | undefined, since: Date) =>
  expect(date?.getTime() ?? 0).toBeGreaterThanOrEqual(since.getTime() - 1000);

beforeEach(async () => {
  testUserId = randomUUID();
  for (const mock of [mockUpdateUserById, mockCaptureException, mockResync, mockFirstSave]) mock.mockClear();
  await insertAuthUser(testUserId);
  signInAs();
});

afterEach(async () => {
  await cleanup();
  await deleteUsersAndProfiles(testUserId);
});

describe("GET /api/me", () => {
  it("returns the self shape and self-heals a missing profile row", async () => {
    // No profile pre-inserted — handler must upsert on first call.
    const res = await app.request("/api/me");

    expect(res.status).toBe(200);
    // Strict, so an added or dropped field fails.
    expect(await res.json()).toEqual({
      id: testUserId,
      email: `${testUserId}@testfake.local`,
      profile: {
        id: testUserId,
        displayName: TEST_DISPLAY_NAME,
        slug: toSlug(TEST_DISPLAY_NAME),
        bio: null,
        keywords: [],
        location: null,
        supplementaryInfo: null,
        referredBy: null,
        referredByLegacy: null,
        avatarUrl: null,
        emergencyContact: null,
        currentIntention: null,
        intentionUpdatedAt: null,
        deactivatedAt: null,
        hasPassword: false,
        isAdmin: false,
        hidden: false,
        lastSignedAgreements: null,
        lastUpdatedProfile: null,
        lastReviewedPrograms: null,
        lastUpdatedWeb: null,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      },
      isIvParticipant: false,
    });
    // Confirm the self-heal actually wrote a row.
    expect(await profileRow()).toBeDefined();
  });
});

describe("GET /api/me isIvParticipant", () => {
  let ivProgramId: string;
  const isIvParticipant = async () =>
    ((await (await app.request("/api/me")).json()) as { isIvParticipant: boolean }).isIvParticipant;

  beforeEach(async () => {
    ivProgramId = (await createIVProgram()).id;
    await insertProfile();
  });

  afterEach(resetIVProgram);

  it("is true for a current participant", async () => {
    await db.insert(profilePrograms).values({ profileId: testUserId, programId: ivProgramId });
    expect(await isIvParticipant()).toBe(true);
  });

  it("is false for a participant who left", async () => {
    await db.insert(profilePrograms).values({ profileId: testUserId, programId: ivProgramId, leftAt: new Date() });
    expect(await isIvParticipant()).toBe(false);
  });

  it("is false when no program has the IV feature", async () => {
    await db.insert(profilePrograms).values({ profileId: testUserId, programId: ivProgramId });
    vi.mocked(resolveIVProgram).mockResolvedValue(null);
    expect(await isIvParticipant()).toBe(false);
  });
});

describe("PUT /api/me", () => {
  it("updates allowed fields and returns the self shape", async () => {
    const res = await putMe({
      displayName: "Member Name",
      bio: "Hi, I'm a member.",
      keywords: ["curious", "writing"],
      location: "Lisbon",
      emergencyContact: "Alex · +351 999",
    });

    expect(res.status).toBe(200);
    expect((await res.json()).profile).toMatchObject({
      displayName: "Member Name",
      bio: "Hi, I'm a member.",
      keywords: ["curious", "writing"],
      location: "Lisbon",
      emergencyContact: "Alex · +351 999",
      // Untouched nullable fields remain null; isAdmin stays its default.
      avatarUrl: null,
      isAdmin: false,
    });
  });

  it.each([
    ["isAdmin", { isAdmin: true }],
    ["referredBy", { referredBy: "11111111-1111-1111-1111-111111111111" }],
    ["createdAt", { createdAt: "2026-01-01T00:00:00Z" }],
    ["id", { id: "11111111-1111-1111-1111-111111111111" }],
  ])("rejects non-editable field: %s", async (_label, body) => {
    expect((await putMe(body)).status).toBe(400);
    // Confirm nothing leaked through: isAdmin stays false in DB.
    expect((await profileRow())?.isAdmin ?? false).toBe(false);
  });

  it("rejects keywords that are not an array of strings", async () => {
    expect((await putMe({ keywords: "not-an-array" })).status).toBe(400);
    expect((await putMe({ keywords: [1, 2, 3] })).status).toBe(400);
  });

  it("de-duplicates keywords on save", async () => {
    const res = await putMe({ keywords: ["running", "running", "yoga", "yoga", "running"] });
    expect(res.status).toBe(200);
    expect((await res.json()).profile.keywords).toEqual(["running", "yoga"]);
  });

  it("rejects a malformed JSON body", async () => {
    expect((await app.request("/api/me", { ...jsonInit("PUT", null), body: "{not json" })).status).toBe(400);
  });

  it("rejects a body without a JSON Content-Type instead of ignoring it", async () => {
    const res = await app.request("/api/me", {
      method: "PUT",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ displayName: "Plain Text" }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Content-Type must be application/json" });
  });

  // Slugs are stable once set (#188): renames and clears must not move
  // a member's profile URL out from under previously shared links.
  it.each([
    ["changes", { displayName: "Renamed Member" }],
    ["is cleared", { displayName: null }],
  ])("keeps the existing slug when displayName %s", async (_label, body) => {
    // Self-heal creates the profile with the metadata-derived slug.
    await app.request("/api/me");

    const res = await putMe(body);
    expect(res.status).toBe(200);
    expect((await res.json()).profile.slug).toBe(toSlug(TEST_DISPLAY_NAME));
  });

  it("backfills a null slug from the displayName", async () => {
    await insertProfile({ displayName: null, slug: null });

    const res = await putMe({ displayName: `Backfilled ${TEST_DISPLAY_NAME}` });
    expect(res.status).toBe(200);
    expect((await res.json()).profile.slug).toBe(toSlug(`Backfilled ${TEST_DISPLAY_NAME}`));
  });

  // Names repeat; a derived slug that clashes permutes (-2, then increments).
  it.each([
    ["second member gets -2", [""], "-2"],
    ["third member increments past -2", ["", "-2"], "-3"],
  ])("permutes a taken derived slug: %s", async (_label, takenSuffixes, expectedSuffix) => {
    const base = toSlug(TEST_DISPLAY_NAME);
    for (const suffix of takenSuffixes) await createUser({ displayName: TEST_DISPLAY_NAME, slug: `${base}${suffix}` });
    await insertProfile({ displayName: null, slug: null });

    const res = await putMe({ displayName: TEST_DISPLAY_NAME });
    expect(res.status).toBe(200);
    expect((await res.json()).profile).toMatchObject({
      displayName: TEST_DISPLAY_NAME,
      slug: `${base}${expectedSuffix}`,
    });
  });

  it("sets an explicitly chosen slug, normalized", async () => {
    await app.request("/api/me");

    const res = await putMe({ slug: `My Custom URL ${testUserId.slice(0, 8)}!` });
    expect(res.status).toBe(200);
    expect((await res.json()).profile.slug).toBe(`my-custom-url-${testUserId.slice(0, 8)}`);
  });

  it.each([
    ["null", null],
    ["empty", ""],
    ["punctuation-only", "!!!"],
    ["a UUID, which would read as a member's id", "11111111-1111-4111-8111-111111111111"],
  ])("rejects an invalid slug: %s", async (_label, slug) => {
    expect((await putMe({ slug })).status).toBe(400);
  });

  it("returns 409 when an explicitly chosen slug is already taken", async () => {
    const takenSlug = `taken-${testUserId.slice(0, 8)}`;
    await createUser({ displayName: "Slug Owner", slug: takenSlug });

    const res = await putMe({ slug: takenSlug });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already taken/i);
    // The failed update must leave the caller's own slug untouched.
    expect((await profileRow())?.slug).not.toBe(takenSlug);
  });

  it("mirrors a displayName edit into auth.users.user_metadata", async () => {
    // A user whose metadata carries GoTrue-managed fields alongside the
    // name, so we can prove the sync preserves them.
    signInAs({ user_metadata: { displayName: "Old Name", email_verified: true, sub: testUserId } });

    expect((await putMe({ displayName: "Fresh Name" })).status).toBe(200);
    expect(mockUpdateUserById).toHaveBeenCalledTimes(1);
    expect(mockUpdateUserById).toHaveBeenCalledWith(testUserId, {
      // GoTrue-managed fields survive; only displayName changes.
      user_metadata: { displayName: "Fresh Name", email_verified: true, sub: testUserId },
    });
  });

  it("clears the metadata displayName when set to null", async () => {
    expect((await putMe({ displayName: null })).status).toBe(200);
    expect(mockUpdateUserById).toHaveBeenCalledWith(testUserId, { user_metadata: { displayName: null } });
  });

  it("does not touch auth metadata when displayName is absent", async () => {
    expect((await putMe({ bio: "Edited my bio, not my name." })).status).toBe(200);
    expect(mockUpdateUserById).not.toHaveBeenCalled();
  });

  it("still succeeds (and captures) when the metadata sync fails", async () => {
    // The profile write already committed, so the request still succeeds.
    mockUpdateUserById.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "gotrue down" },
      // biome-ignore lint/suspicious/noExplicitAny: partial admin error shape
    } as any);

    const res = await putMe({ displayName: "Resilient Name" });
    expect(res.status).toBe(200);
    expect((await res.json()).profile.displayName).toBe("Resilient Name");
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
  });

  it("pushes a Buttondown name resync on a subsequent name edit", async () => {
    // Saved once already, so not a first save. The explicit slug avoids a
    // backfill colliding with parallel files.
    await insertProfile({
      displayName: "Old Name",
      slug: `sub-edit-${testUserId.slice(0, 8)}`,
      lastUpdatedProfile: new Date(),
    });

    expect((await putMe({ displayName: "Renamed Member" })).status).toBe(200);
    expect(mockResync).toHaveBeenCalledTimes(1);
    expect(mockResync).toHaveBeenCalledWith(expect.objectContaining({ profileId: testUserId, reason: "update-name" }));
    // First-save hook is the other branch — it must not also fire.
    expect(mockFirstSave).not.toHaveBeenCalled();
  });

  it("does not push a name resync on the first save (the first-save hook owns it)", async () => {
    // No prior save: lastUpdatedProfile is null, so this is a first save.
    expect((await putMe({ displayName: "First Name" })).status).toBe(200);
    expect(mockResync).not.toHaveBeenCalled();
    expect(mockFirstSave).toHaveBeenCalledTimes(1);
  });

  it("does not push a name resync when displayName is absent", async () => {
    await insertProfile({
      displayName: "Steady Name",
      slug: `steady-${testUserId.slice(0, 8)}`,
      lastUpdatedProfile: new Date(),
    });

    expect((await putMe({ bio: "Edited my bio, not my name." })).status).toBe(200);
    expect(mockResync).not.toHaveBeenCalled();
  });
});

describe("PUT /api/me stamp routes", () => {
  beforeEach(() => insertProfile({ displayName: "Stamp Tester" }));

  it.each([
    ["/api/me/last-updated-web", "lastUpdatedWeb"],
    ["/api/me/last-signed-agreements", "lastSignedAgreements"],
    ["/api/me/last-reviewed-programs", "lastReviewedPrograms"],
  ] as const)("PUT %s stamps %s on the profile", async (path, column) => {
    const before = new Date();
    const res = await app.request(path, { method: "PUT" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    recentlyStamped((await profileRow())[column], before);
  });

  it("re-clicking Done bumps the web timestamp forward", async () => {
    await app.request("/api/me/last-updated-web", { method: "PUT" });
    const first = (await profileRow()).lastUpdatedWeb;

    await new Promise((r) => setTimeout(r, 10));
    await app.request("/api/me/last-updated-web", { method: "PUT" });

    expect((await profileRow()).lastUpdatedWeb?.getTime() ?? 0).toBeGreaterThan(first?.getTime() ?? 0);
  });
});

describe("POST /api/me/deactivate and /api/me/reactivate", () => {
  const post = (path: string) => app.request(path, { method: "POST" });

  // GET /me creates the profile row.
  beforeEach(() => app.request("/api/me"));

  it("deactivate sets deactivated_at, and GET /me exposes it", async () => {
    const before = new Date();
    const res = await post("/api/me/deactivate");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    recentlyStamped((await profileRow()).deactivatedAt, before);
    expect((await (await app.request("/api/me")).json()).profile.deactivatedAt).not.toBeNull();
  });

  it("reactivate clears deactivated_at", async () => {
    await post("/api/me/deactivate");
    expect((await profileRow()).deactivatedAt).not.toBeNull();

    const res = await post("/api/me/reactivate");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect((await profileRow()).deactivatedAt).toBeNull();
  });
});

describe("the member's password", () => {
  const removePassword = () => app.request("/api/me/password", { method: "DELETE" });

  it("is recorded once set, and gone once removed", async () => {
    await insertProfile();
    expect((await app.request("/api/me/password-flag", { method: "POST" })).status).toBe(200);
    expect((await profileRow()).hasPassword).toBe(true);

    expect((await removePassword()).status).toBe(200);
    expect((await profileRow()).hasPassword).toBe(false);
    // Replaced with one nobody knows, since GoTrue can't clear it.
    expect(mockUpdateUserById).toHaveBeenCalledWith(testUserId, { password: expect.stringMatching(/.{36}/) });
  });

  it("stays recorded when it couldn't be removed, so the member can retry", async () => {
    await insertProfile({ hasPassword: true });
    mockUpdateUserById.mockResolvedValueOnce({ data: { user: null }, error: new AuthError("nope", 500) });
    const res = await removePassword();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "nope" });
    expect((await profileRow()).hasPassword).toBe(true);
  });
});

describe("PUT /api/me intention timestamp", () => {
  // A clearly-historical timestamp so "did it move to now()?" is unambiguous.
  const OLD = new Date("2020-01-01T00:00:00.000Z");
  const withIntention = (currentIntention: string) =>
    insertProfile({ displayName: "Intent Tester", currentIntention, intentionUpdatedAt: OLD });

  it("stamps intentionUpdatedAt when an intention is first set", async () => {
    await insertProfile({ displayName: "Intent Tester" });
    const before = new Date();

    const res = await putMe({ currentIntention: "Ship the intentions cloud" });
    expect(res.status).toBe(200);
    const { profile } = await res.json();
    expect(profile.currentIntention).toBe("Ship the intentions cloud");
    expect(profile.intentionUpdatedAt).not.toBeNull();
    recentlyStamped((await profileRow()).intentionUpdatedAt, before);
  });

  it("re-stamps intentionUpdatedAt when the intention text changes", async () => {
    await withIntention("Old intention");
    const before = new Date();

    expect((await putMe({ currentIntention: "New intention" })).status).toBe(200);
    const row = await profileRow();
    expect(row.currentIntention).toBe("New intention");
    recentlyStamped(row.intentionUpdatedAt, before);
    expect(row.intentionUpdatedAt?.getTime()).not.toBe(OLD.getTime());
  });

  it("leaves intentionUpdatedAt untouched when an unrelated field is edited", async () => {
    await withIntention("Steady intention");

    expect((await putMe({ bio: "Just updating my bio." })).status).toBe(200);
    const row = await profileRow();
    expect(row.bio).toBe("Just updating my bio.");
    // Editing a bio must not float a stale intention to the top of the cloud.
    expect(row.intentionUpdatedAt?.getTime()).toBe(OLD.getTime());
  });

  it("does not re-stamp when the same intention text is submitted again", async () => {
    await withIntention("Same intention");

    expect((await putMe({ currentIntention: "Same intention" })).status).toBe(200);
    expect((await profileRow()).intentionUpdatedAt?.getTime()).toBe(OLD.getTime());
  });
});
