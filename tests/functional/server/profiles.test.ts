import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { toSlug } from "@/lib/slug";
import { db } from "@/server/db";
import {
  getProfileForMember,
  getProfileForSelf,
  listCurrentIntentions,
  listHiddenMembers,
  listMembers,
  setProfileHidden,
  upsertProfile,
  withSlugPermutation,
} from "@/server/profiles";
import { profiles } from "@/server/schema";

import {
  cleanup,
  createUser,
  deleteUsersAndProfiles,
  failedQuery,
  fakeUser,
  insertAuthUser,
  insertUserAndProfile,
} from "./helpers";

// Unique per run, as in api-me.test.ts.
const TEST_DISPLAY_NAME = `Test User ${randomUUID().slice(0, 8)}z`;

const profileRows = (id: string) => db.select().from(profiles).where(eq(profiles.id, id));

afterEach(cleanup);

describe("upsertProfile", () => {
  let testUserId: string;
  const signingIn = (user_metadata: Record<string, unknown> = { displayName: TEST_DISPLAY_NAME }) =>
    fakeUser(testUserId, { user_metadata });

  // An auth user with no profile yet: the state at first sign-in.
  beforeEach(async () => {
    testUserId = randomUUID();
    await insertAuthUser(testUserId);
  });

  afterEach(() => deleteUsersAndProfiles(testUserId));

  it("is idempotent, reporting created=true on the first call only", async () => {
    expect(await upsertProfile(signingIn())).toEqual({ created: true });
    expect(await upsertProfile(signingIn())).toEqual({ created: false });

    const rows = await profileRows(testUserId);
    expect(rows).toHaveLength(1);
    expect(rows[0].displayName).toBe(TEST_DISPLAY_NAME);
  });

  it("stores a null displayName when user_metadata is empty", async () => {
    await upsertProfile(signingIn({}));
    expect((await profileRows(testUserId))[0].displayName).toBeNull();
  });

  it("permutes the slug when the derived slug is already taken", async () => {
    // A sign-in must not break on a display-name twin (#188) — the
    // newcomer gets the next free permutation of the shared name.
    await createUser({ displayName: TEST_DISPLAY_NAME, slug: toSlug(TEST_DISPLAY_NAME) });

    expect(await upsertProfile(signingIn())).toEqual({ created: true });
    expect(await profileRows(testUserId)).toEqual([
      expect.objectContaining({ displayName: TEST_DISPLAY_NAME, slug: `${toSlug(TEST_DISPLAY_NAME)}-2` }),
    ]);
  });
});

describe("withSlugPermutation", () => {
  // A write that fails with a slug-unique violation for every slug in
  // `taken`, recording what it was asked to write.
  const fakeWrite = (taken: string[], calls: (string | null)[]) => async (slug: string | null) => {
    calls.push(slug);
    if (slug !== null && taken.includes(slug)) {
      throw failedQuery({ code: "23505", constraint_name: "profiles_slug_unique" });
    }
    return slug;
  };

  it("writes a null slug when the input normalizes to nothing", async () => {
    // Permuting "" would make "-2" the member's whole URL.
    const calls: (string | null)[] = [];
    expect(await withSlugPermutation("", fakeWrite([], calls))).toBeNull();
    expect(calls).toEqual([null]);
  });

  it("writes a null slug when the name looks like a member ID", async () => {
    const calls: (string | null)[] = [];
    expect(await withSlugPermutation(randomUUID(), fakeWrite([], calls))).toBeNull();
    expect(calls).toEqual([null]);
  });

  it("permutes through taken slugs to the first free one", async () => {
    const calls: (string | null)[] = [];
    expect(await withSlugPermutation("aria-chen", fakeWrite(["aria-chen", "aria-chen-2"], calls))).toBe("aria-chen-3");
    expect(calls).toEqual(["aria-chen", "aria-chen-2", "aria-chen-3"]);
  });

  it("falls back to a null slug when every permutation is taken", async () => {
    const taken = ["aria-chen", ...Array.from({ length: 20 }, (_, i) => `aria-chen-${i + 2}`)];
    const calls: (string | null)[] = [];
    expect(await withSlugPermutation("aria-chen", fakeWrite(taken, calls))).toBeNull();
    expect(calls.at(-1)).toBeNull();
  });

  it("rethrows non-slug-clash errors", async () => {
    await expect(
      withSlugPermutation("aria-chen", async () => {
        throw new Error("connection lost");
      }),
    ).rejects.toThrow("connection lost");
  });
});

describe("profile views", () => {
  it("getProfileForSelf returns null for an unknown id, else the full self shape", async () => {
    expect(await getProfileForSelf(randomUUID())).toBeNull();

    const profile = await getProfileForSelf(await createUser({ displayName: "Me" }));
    // Explicit key list guards against accidental field removal during
    // future refactors and locks in emergencyContact visibility for
    // self. Programs are deliberately NOT a profile field.
    expect(Object.keys(profile ?? {}).sort()).toEqual(
      [
        "id",
        "displayName",
        "slug",
        "bio",
        "keywords",
        "location",
        "supplementaryInfo",
        "referredBy",
        "referredByLegacy",
        "avatarUrl",
        "emergencyContact",
        "currentIntention",
        "intentionUpdatedAt",
        "deactivatedAt",
        "hasPassword",
        "isAdmin",
        "hidden",
        "lastSignedAgreements",
        "lastUpdatedProfile",
        "lastReviewedPrograms",
        "lastUpdatedWeb",
        "createdAt",
        "updatedAt",
      ].sort(),
    );
  });

  it("getProfileForMember returns only the public fields, and null for an unknown id", async () => {
    const profile = await getProfileForMember(await createUser({ displayName: "Test Member", bio: "Hello" }));
    expect(profile?.displayName).toBe("Test Member");
    // No emergencyContact or isAdmin.
    expect(Object.keys(profile ?? {}).sort()).toEqual(
      [
        "id",
        "slug",
        "displayName",
        "bio",
        "keywords",
        "location",
        "supplementaryInfo",
        "avatarUrl",
        "email",
        "currentIntention",
        "intentionUpdatedAt",
        "createdAt",
      ].sort(),
    );
    expect(await getProfileForMember(randomUUID())).toBeNull();
  });

  it("getProfileForMember reads a UUID as an id, never as another member's slug", async () => {
    const id = randomUUID();
    // First, so an unordered query that matched both would find it.
    await createUser({ displayName: "Squatter", slug: id });
    await insertUserAndProfile(id, { displayName: "Real Owner" });
    const found = await getProfileForMember(id);
    await deleteUsersAndProfiles(id);
    expect(found?.displayName).toBe("Real Owner");
  });
});

describe("profiles.hidden", () => {
  let visibleId: string;
  let hiddenId: string;

  beforeEach(async () => {
    visibleId = await createUser({ displayName: "Visible Vera", bio: "Here to be seen" });
    hiddenId = await createUser({ displayName: "Hidden Henry", hidden: true });
  });

  it("defaults to false on insert, and getProfileForSelf surfaces it so /me can tell the member", async () => {
    expect((await getProfileForSelf(visibleId))?.hidden).toBe(false);
    expect((await getProfileForSelf(hiddenId))?.hidden).toBe(true);
  });

  it("listMembers and getProfileForMember exclude hidden accounts", async () => {
    const ids = (await listMembers()).map((m) => m.id);
    expect(ids).toContain(visibleId);
    expect(ids).not.toContain(hiddenId);
    expect(await getProfileForMember(hiddenId)).toBeNull();
  });

  it("listHiddenMembers returns only hidden profiles", async () => {
    const ids = (await listHiddenMembers()).map((m) => m.id);
    expect(ids).toContain(hiddenId);
    expect(ids).not.toContain(visibleId);
  });

  it("setProfileHidden flips the flag both ways and 404s for unknown ids", async () => {
    expect(await setProfileHidden({ profileId: visibleId, hidden: true })).toEqual({ ok: true });
    expect(await getProfileForMember(visibleId)).toBeNull();
    expect(await setProfileHidden({ profileId: visibleId, hidden: false })).toEqual({ ok: true });
    expect(await getProfileForMember(visibleId)).not.toBeNull();
    expect(await setProfileHidden({ profileId: randomUUID(), hidden: true })).toEqual({ error: "not_found" });
  });
});

describe("current intentions", () => {
  it("lists members with an intention, freshest first, leaving out hidden and deactivated ones", async () => {
    const intention = (hoursAgo: number, opts = {}) =>
      createUser({
        displayName: "Intender",
        currentIntention: "Listen more",
        intentionUpdatedAt: new Date(Date.now() - hoursAgo * 60 * 60 * 1000),
        ...opts,
      });
    const older = await intention(2);
    const newer = await intention(1);
    const excluded = [
      await intention(1, { hidden: true }),
      await intention(1, { deactivatedAt: new Date() }),
      await intention(1, { currentIntention: "  " }),
    ];

    const ids = (await listCurrentIntentions()).map((i) => i.id);
    expect(ids.indexOf(newer)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(newer)).toBeLessThan(ids.indexOf(older));
    for (const id of excluded) expect(ids).not.toContain(id);
  });
});

describe("directory onboarding gate", () => {
  it("lists a member only once their profile has a non-blank bio", async () => {
    // The state an invite signup is in before the welcome profile step:
    // displayName from auth metadata, no bio yet.
    const pendingId = await createUser({ displayName: "Pending Pete" });
    const listed = async () => (await listMembers()).some((m) => m.id === pendingId);
    expect(await listed()).toBe(false);

    await db.update(profiles).set({ bio: "   " }).where(eq(profiles.id, pendingId));
    expect(await listed()).toBe(false);

    await db.update(profiles).set({ bio: "Hello, I exist now" }).where(eq(profiles.id, pendingId));
    expect(await listed()).toBe(true);
  });
});
