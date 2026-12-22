import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabasePublishableKey, supabaseUrl } from "@/lib/supabase/env";
import app from "@/server/api";
import { db } from "@/server/db";
import { invites, profiles } from "@/server/schema";

import { cleanup, createUser, jsonInit, mintInvite } from "./helpers";

// Runs against the local GoTrue, unmocked: whether an account can be made
// depends on its settings as much as on our code.

type AuthRow = { id: string; confirmed: boolean; displayName: string | null };

const authRows = async (email: string) =>
  (await db.execute(sql`
    SELECT id, email_confirmed_at IS NOT NULL AS confirmed, raw_user_meta_data->>'displayName' AS "displayName"
    FROM auth.users WHERE email = ${email}
  `)) as unknown as AuthRow[];

const signup = (code: string, body: unknown) => app.request(`/api/invites/${code}/signup`, jsonInit("POST", body));

describe("POST /api/invites/:code/signup", () => {
  let creatorId: string;
  let email: string;

  beforeEach(async () => {
    creatorId = await createUser();
    email = `invitee-${randomUUID()}@testfake.local`;
  });

  afterEach(async () => {
    for (const { id } of await authRows(email)) await supabaseAdmin.auth.admin.deleteUser(id);
    await cleanup();
  });

  it("creates a confirmed account with the display name, and no session, profile or redemption", async () => {
    const { code } = await mintInvite(creatorId);

    const res = await signup(code, { email, displayName: "  Future Member " });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("set-cookie")).toBeNull();

    const [user] = await authRows(email);
    expect(user).toMatchObject({ confirmed: true, displayName: "Future Member" });
    expect(await db.select().from(profiles).where(eq(profiles.id, user.id))).toEqual([]);
    const [invite] = await db.select().from(invites).where(eq(invites.code, code));
    expect(invite.redeemedAt).toBeNull();
  });

  it("answers the same for an existing account and leaves it unchanged", async () => {
    const { code } = await mintInvite(creatorId);
    await signup(code, { email, displayName: "First Name" });

    const res = await signup(code, { email, displayName: "Second Name" });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(await authRows(email)).toMatchObject([{ displayName: "First Name" }]);
  });

  it.each([
    ["revoked", { revokedAt: sql`now()` }],
    ["expired", { createdAt: sql`now() - interval '2 days'`, expiresAt: sql`now() - interval '1 day'` }],
    ["redeemed", { redeemedAt: sql`now()` }],
  ])("creates nothing for a %s invite", async (reason, set) => {
    const { code } = await mintInvite(creatorId);
    await db.update(invites).set(set).where(eq(invites.code, code));

    const res = await signup(code, { email, displayName: "Too Late" });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "invalid_invite", reason });
    expect(await authRows(email)).toEqual([]);
  });

  it("creates nothing for an unknown code", async () => {
    const res = await signup("ZZZZZZZZZZ", { email, displayName: "No Invite" });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "invalid_invite", reason: "not_found" });
    expect(await authRows(email)).toEqual([]);
  });

  it("rejects a malformed email and an overlong name", async () => {
    const { code } = await mintInvite(creatorId);

    const badEmail = await signup(code, { email: "not-an-email", displayName: "Someone" });
    expect(badEmail.status).toBe(400);
    expect(await badEmail.json()).toEqual({ error: "invalid_email" });

    const longName = await signup(code, { email, displayName: "x".repeat(101) });
    expect(longName.status).toBe(400);
    expect(await authRows(email)).toEqual([]);
  });
});

// supabase/config.toml's [auth] enable_signup = false, which prod mirrors.
describe("Supabase's own signup", () => {
  const anonymous = () =>
    createClient(supabaseUrl, supabasePublishableKey, { auth: { persistSession: false, autoRefreshToken: false } });

  it("refuses an account made with a password", async () => {
    const email = `outsider-${randomUUID()}@testfake.local`;
    const { data, error } = await anonymous().auth.signUp({ email, password: randomUUID() });

    expect(error?.code).toBe("signup_disabled");
    expect(data.session).toBeNull();
    expect(await authRows(email)).toEqual([]);
  });

  it("refuses an account made with an email link", async () => {
    const email = `outsider-${randomUUID()}@testfake.local`;
    const { error } = await anonymous().auth.signInWithOtp({ email });

    expect(error?.code).toBe("signup_disabled");
    expect(await authRows(email)).toEqual([]);
  });
});
