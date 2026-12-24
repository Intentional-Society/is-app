import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
}));

// Lets a test make a step fail in the database.
vi.mock(import("@/server/profiles"), { spy: true });
vi.mock(import("@/server/relations"), { spy: true });

import { captureException as Sentry_captureException } from "@sentry/nextjs";
import { log } from "next-axiom";

import { GET, POST } from "@/app/auth/callback/route";
import { createClient } from "@/lib/supabase/server";
import { db } from "@/server/db";
import { createInvite, createMultiUseInvite } from "@/server/invites";
import { upsertProfile } from "@/server/profiles";
import { materializeInviteRelations } from "@/server/relations";
import { invites, profilePrograms, profiles } from "@/server/schema";

import { deleteUsersAndProfiles, ensureWeeklyProgram, insertAuthUser } from "./helpers";

const mockCreateClient = vi.mocked(createClient);

const makeGet = (path: string) => new NextRequest(new URL(path, "http://testfake.local"));

// The transit form auto-submits a urlencoded POST back to the route;
// these requests stand in for that submission.
const makePost = (fields: Record<string, string>) =>
  new NextRequest(new URL("/auth/callback", "http://testfake.local"), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });

const expectRedirect = (res: Response, status: number, path: string) => {
  expect(res.status).toBe(status);
  expect(res.headers.get("location")).toBe(`http://testfake.local${path}`);
};

const mockSupabase = (userId: string | null) => {
  const signOut = vi.fn().mockResolvedValue({ error: null });
  mockCreateClient.mockResolvedValue({
    auth: {
      verifyOtp: vi.fn().mockResolvedValue({
        data: userId
          ? {
              user: {
                id: userId,
                email: "newbie@testfake.local",
                user_metadata: { displayName: "New Member" },
                app_metadata: {},
                aud: "authenticated",
                created_at: "2026-01-01T00:00:00Z",
              },
              session: { access_token: "x", refresh_token: "y" },
            }
          : { user: null, session: null },
        error: userId ? null : { message: "expired", status: 400 },
      }),
      signOut,
    },
    // biome-ignore lint/suspicious/noExplicitAny: test mock shape
  } as any);
  return { signOut };
};

const membershipsOf = (profileId: string) =>
  db.select().from(profilePrograms).where(eq(profilePrograms.profileId, profileId));
const profileRows = (id: string) => db.select().from(profiles).where(eq(profiles.id, id));

beforeEach(() => {
  mockCreateClient.mockReset();
  vi.mocked(Sentry_captureException).mockClear();
});

describe("GET /auth/callback (renders the transit page, never verifies)", () => {
  it.each([
    ["the token_hash query param is absent", "type=email"],
    ["the type query param is absent", "token_hash=abc"],
    // `signup` is a valid EmailOtpType in the Supabase SDK but our templates
    // never emit it — the runtime guard rejects it before we ever render a
    // verifiable form.
    ["type is not one we handle", "token_hash=abc&type=signup"],
  ])("redirects to /signin?error=missing_token when %s", (_label, query) => {
    expectRedirect(GET(makeGet(`/auth/callback?${query}`)), 307, "/signin?error=missing_token");
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("renders an auto-submit form on a valid GET without consuming the token", async () => {
    // The defining property of the fix (issue #325): a bare GET — which
    // is all an email link scanner does — must NOT call verifyOtp, so the
    // single-use token survives for the member's real click.
    const res = GET(makeGet("/auth/callback?token_hash=tok123&type=email"));

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("cache-control")).toBe("no-store");

    const html = await res.text();
    for (const fragment of [
      'method="POST"',
      'action="/auth/callback"',
      'name="token_hash"',
      'value="tok123"',
      'name="type"',
    ]) {
      expect(html).toContain(fragment);
    }
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("carries the invite code into the transit form", async () => {
    const html = await GET(makeGet("/auth/callback?token_hash=tok123&type=email&invite=ABCDEFGHIJ")).text();
    expect(html).toContain('name="invite"');
    expect(html).toContain('value="ABCDEFGHIJ"');
  });

  it("escapes untrusted query values reflected into the form", async () => {
    const res = GET(makeGet(`/auth/callback?token_hash=${encodeURIComponent('"><script>x()</script>')}&type=email`));
    const html = await res.text();

    expect(html).not.toContain("<script>x()</script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("POST /auth/callback (verifies the token)", () => {
  it("redirects to /signin?error=missing_token when params are absent", async () => {
    expectRedirect(await POST(makePost({ type: "email" })), 303, "/signin?error=missing_token");
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("redirects to /signin?error=verify_failed when verifyOtp errors", async () => {
    mockSupabase(null);
    expectRedirect(await POST(makePost({ token_hash: "bad", type: "email" })), 303, "/signin?error=verify_failed");
  });

  it("redirects recovery flows to /auth/reset-password without touching the profile", async () => {
    const userId = randomUUID();
    await insertAuthUser(userId);
    mockSupabase(userId);

    try {
      expectRedirect(await POST(makePost({ token_hash: "hash", type: "recovery" })), 303, "/auth/reset-password");
      // No profile row created — recovery branch skips that step.
      expect(await profileRows(userId)).toHaveLength(0);
    } finally {
      await deleteUsersAndProfiles(userId);
    }
  });
});

describe("POST /auth/callback (ordinary sign-in, auto-subscribe to weekly-web-updates)", () => {
  let userId: string;
  let weeklyProgramId: string;

  beforeEach(async () => {
    userId = randomUUID();
    await insertAuthUser(userId);
    weeklyProgramId = await ensureWeeklyProgram();
  });

  afterEach(() => deleteUsersAndProfiles(userId));

  it("auto-subscribes the new member to weekly-web-updates", async () => {
    mockSupabase(userId);
    expectRedirect(await POST(makePost({ token_hash: "hash", type: "email" })), 303, "/");
    expect((await membershipsOf(userId)).map((r) => r.programId)).toEqual([weeklyProgramId]);
  });

  it("reports a failed profile upsert and asks the member to retry", async () => {
    mockSupabase(userId);
    vi.mocked(upsertProfile).mockRejectedValueOnce(new Error("connection reset"));
    expectRedirect(await POST(makePost({ token_hash: "hash", type: "email" })), 303, "/signin?error=profile_error");
    expect(Sentry_captureException).toHaveBeenCalled();
    expect(await membershipsOf(userId)).toHaveLength(0);
  });

  it("does not re-subscribe an existing member who has opted out", async () => {
    // Simulate a member who signed in once (so their profile exists)
    // and then opted out of the weekly update.
    await db.insert(profiles).values({ id: userId, displayName: "Returning" });
    mockSupabase(userId);

    expectRedirect(await POST(makePost({ token_hash: "hash", type: "email" })), 303, "/");
    expect(await membershipsOf(userId)).toHaveLength(0);
  });
});

describe("POST /auth/callback (invited sign-in, invite field)", () => {
  let inviterId: string;
  let newUserId: string;
  let weeklyProgramId: string;

  beforeEach(async () => {
    inviterId = randomUUID();
    newUserId = randomUUID();
    await insertAuthUser(inviterId);
    await db.insert(profiles).values({ id: inviterId, displayName: "Inviter" });
    await insertAuthUser(newUserId);
    weeklyProgramId = await ensureWeeklyProgram();
  });

  afterEach(async () => {
    await deleteUsersAndProfiles(newUserId, inviterId);
  });

  const invitePost = (inviteCode: string) => makePost({ token_hash: "hash", type: "email", invite: inviteCode });
  const seedInvite = async () => {
    const r = await createInvite({ createdBy: inviterId, note: "welcome to the society, friend" });
    if ("error" in r) throw new Error("seed failed");
    return r.code;
  };

  it("redeems a valid invite and stamps referredBy + displayName", async () => {
    const code = await seedInvite();
    mockSupabase(newUserId);

    expectRedirect(await POST(invitePost(code)), 303, "/");

    const [inviteRow] = await db.select().from(invites).where(eq(invites.code, code));
    expect((await profileRows(newUserId))[0]).toMatchObject({
      referredBy: inviterId,
      referredByInvite: inviteRow.id,
      displayName: "New Member",
    });
    expect(inviteRow.redeemedBy).toBe(newUserId);
    expect(inviteRow.redeemedAt).not.toBeNull();
  });

  it("signs out and redirects with invite_invalid when the code is already redeemed", async () => {
    const code = await seedInvite();
    await db.update(invites).set({ redeemedBy: inviterId, redeemedAt: sql`now()` }).where(eq(invites.code, code));
    const { signOut } = mockSupabase(newUserId);

    expectRedirect(await POST(invitePost(code)), 303, "/signin?error=invite_invalid");
    expect(signOut).toHaveBeenCalledOnce();
    // No profile created for the would-be new user.
    expect(await profileRows(newUserId)).toHaveLength(0);
  });

  it("redirects with invite_invalid when the code does not exist", async () => {
    const { signOut } = mockSupabase(newUserId);
    expectRedirect(await POST(invitePost("ZZZZZZZZZZ")), 303, "/signin?error=invite_invalid");
    expect(signOut).toHaveBeenCalledOnce();
  });

  it("reports a database failure, keeps the invite unspent, and asks the member to retry", async () => {
    const code = await seedInvite();
    mockSupabase(newUserId);
    vi.mocked(materializeInviteRelations).mockImplementationOnce(async (tx) => {
      await tx.execute(sql`SELECT 1 / 0`);
    });
    const warn = vi.spyOn(log, "warn");

    expectRedirect(await POST(invitePost(code)), 303, "/signin?error=profile_error");
    expect(Sentry_captureException).toHaveBeenCalled();
    // 22012 = division_by_zero, the SQLSTATE of the failure above.
    expect(warn).toHaveBeenCalledWith("invite redemption failed", expect.objectContaining({ pgCode: "22012" }));

    const [inviteRow] = await db.select().from(invites).where(eq(invites.code, code));
    expect(inviteRow.redeemedAt).toBeNull();
    expect(await profileRows(newUserId)).toHaveLength(0);
  });

  it("auto-subscribes the newly redeemed member to weekly-web-updates", async () => {
    const code = await seedInvite();
    mockSupabase(newUserId);

    expectRedirect(await POST(invitePost(code)), 303, "/");
    expect((await membershipsOf(newUserId)).map((r) => r.programId)).toEqual([weeklyProgramId]);
  });
});

describe("POST /auth/callback (multi-use invite)", () => {
  let adminId: string;
  let userA: string;
  let userB: string;
  let weeklyProgramId: string;

  beforeEach(async () => {
    adminId = randomUUID();
    userA = randomUUID();
    userB = randomUUID();
    for (const id of [adminId, userA, userB]) await insertAuthUser(id);
    await db.insert(profiles).values({ id: adminId, displayName: "Admin", isAdmin: true });
    weeklyProgramId = await ensureWeeklyProgram();
  });

  afterEach(async () => {
    await deleteUsersAndProfiles(userA, userB, adminId);
  });

  const invitePost = (inviteCode: string) => makePost({ token_hash: "hash", type: "email", invite: inviteCode });
  const seedMultiUse = async (expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)) => {
    const r = await createMultiUseInvite({ createdBy: adminId, note: "friends at the convening", expiresAt });
    const [row] = await db.select().from(invites).where(eq(invites.code, r.code));
    return row;
  };

  it("lets several members sign up with one code, leaving the invite untouched", async () => {
    const invite = await seedMultiUse();

    for (const userId of [userA, userB]) {
      mockSupabase(userId);
      expectRedirect(await POST(invitePost(invite.code)), 303, "/");
      expect((await profileRows(userId))[0]).toMatchObject({
        referredByInvite: invite.id,
        referredBy: null,
        displayName: "New Member",
      });
      expect((await membershipsOf(userId)).map((r) => r.programId)).toEqual([weeklyProgramId]);
    }

    const [after] = await db.select().from(invites).where(eq(invites.id, invite.id));
    expect(after).toMatchObject({ redeemedBy: null, redeemedAt: null, revokedAt: null });
  });

  it("leaves an existing member's referral columns unchanged", async () => {
    const invite = await seedMultiUse();
    await db.insert(profiles).values({ id: userA, displayName: "Returning", referredBy: adminId });
    mockSupabase(userA);

    expectRedirect(await POST(invitePost(invite.code)), 303, "/");
    expect((await profileRows(userA))[0]).toMatchObject({
      displayName: "Returning",
      referredBy: adminId,
      referredByInvite: null,
    });
    expect(await membershipsOf(userA)).toHaveLength(0);
  });

  it.each([
    ["revoked", { revokedAt: new Date() }],
    ["expired", { createdAt: new Date(Date.now() - 2000), expiresAt: new Date(Date.now() - 1000) }],
  ])("signs out with invite_invalid when the code is %s", async (_label, set) => {
    const invite = await seedMultiUse();
    await db.update(invites).set(set).where(eq(invites.id, invite.id));
    const { signOut } = mockSupabase(userA);

    expectRedirect(await POST(invitePost(invite.code)), 303, "/signin?error=invite_invalid");
    expect(signOut).toHaveBeenCalledOnce();
    expect(await profileRows(userA)).toHaveLength(0);
  });
});
