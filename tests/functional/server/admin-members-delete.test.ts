import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

// deleteMemberAccount calls supabaseAdmin.auth.admin.deleteUser; clearAvatar
// (also reached) touches supabaseAdmin.storage. Mock the whole admin client.
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    auth: { admin: { deleteUser: vi.fn() } },
    storage: {
      from: () => ({
        remove: vi.fn().mockResolvedValue({ data: [], error: null }),
        createSignedUrls: vi.fn().mockResolvedValue({ data: [], error: null }),
      }),
    },
  },
}));

import { supabaseAdmin } from "@/lib/supabase/admin";
import app from "@/server/api";
import { db } from "@/server/db";
import { invites, profilePrograms, profiles, relations } from "@/server/schema";

import { authAs, cleanup, createProgram, createUser } from "./helpers";

const mockDeleteUser = vi.mocked(supabaseAdmin.auth.admin.deleteUser);

const profileExists = async (id: string): Promise<boolean> =>
  (await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, id))).length > 0;

const seedInvite = async (values: { createdBy: string; redeemedBy?: string; redeemedAt?: Date }) => {
  const id = randomUUID();
  await db.insert(invites).values({
    id,
    code: `code-${id.slice(0, 8)}`,
    note: "welcome",
    expiresAt: new Date(Date.now() + 86_400_000),
    ...values,
  });
  return id;
};
const inviteRow = async (id: string) => (await db.select().from(invites).where(eq(invites.id, id)))[0];

describe("DELETE /api/admin/members/:id", () => {
  let admin: string;

  const del = (id: string) => app.request(`/api/admin/members/${id}`, { method: "DELETE" });

  beforeEach(async () => {
    mockDeleteUser.mockResolvedValue({ data: { user: null }, error: null } as never);
    admin = await createUser({ isAdmin: true, displayName: "Admin" });
    authAs(admin);
  });

  afterEach(async () => {
    mockDeleteUser.mockReset();
    await cleanup();
  });

  it("deletes a member: profile + memberships gone, deleteUser called", async () => {
    const target = await createUser({ displayName: "Target Member" });
    await db.insert(profilePrograms).values({ profileId: target, programId: await createProgram() });

    const res = await del(target);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    expect(await profileExists(target)).toBe(false);
    expect(await db.select().from(profilePrograms).where(eq(profilePrograms.profileId, target))).toHaveLength(0);
    expect(mockDeleteUser).toHaveBeenCalledWith(target);
  });

  it("treats a 404 from auth deleteUser as success (idempotent)", async () => {
    const target = await createUser({ displayName: "Ghost" });
    // The auth user is already gone (e.g. never fully provisioned); the
    // profile delete still completes and the call succeeds.
    mockDeleteUser.mockResolvedValueOnce({
      data: { user: null },
      error: { status: 404, message: "User not found" },
    } as never);

    expect((await del(target)).status).toBe(200);
    expect(await profileExists(target)).toBe(false);
  });

  it("cascades relations and anonymizes invites the member created", async () => {
    const target = await createUser({ displayName: "Target" });
    const other = await createUser({ displayName: "Other" });
    // A rated relation requires a value 1-4 (relations_hint_state check).
    await db.insert(relations).values({ relatorId: target, relateeId: other, value: 2 });
    const inviteId = await seedInvite({ createdBy: target });

    expect((await del(target)).status).toBe(200);

    expect(await db.select().from(relations).where(eq(relations.relatorId, target))).toHaveLength(0); // cascade
    const invite = await inviteRow(inviteId);
    expect(invite).toBeDefined(); // survives
    expect(invite.createdBy).toBeNull(); // anonymized, so cleanup() can't find it
    await db.delete(invites).where(eq(invites.id, inviteId));
  });

  it("deletes a member who redeemed an invite (redemption-pair check)", async () => {
    // Regression for the #454 review: redeemed_by FK is ON DELETE SET NULL
    // but redeemed_at has no FK, so the cascade alone leaves the pair
    // inconsistent and the invites_redemption_pair check aborts the delete.
    // Most members onboard by redeeming an invite, so this is the common case.
    const inviter = await createUser({ displayName: "Inviter" });
    const target = await createUser({ displayName: "Redeemer" });
    const inviteId = await seedInvite({ createdBy: inviter, redeemedBy: target, redeemedAt: new Date() });

    expect((await del(target)).status).toBe(200);
    expect(await profileExists(target)).toBe(false);
    // The invite survives with its redemption cleared (pair stays consistent)
    // and its creator intact.
    expect(await inviteRow(inviteId)).toMatchObject({ redeemedBy: null, redeemedAt: null, createdBy: inviter });
  });

  it("refuses self-delete with 403", async () => {
    const res = await del(admin);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "self_delete" });
    expect(await profileExists(admin)).toBe(true);
    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it("refuses deleting another admin with 409", async () => {
    const target = await createUser({ isAdmin: true, displayName: "Other Admin" });
    const res = await del(target);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "is_admin" });
    expect(await profileExists(target)).toBe(true);
    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it("returns 404 for an unknown member", async () => {
    const res = await del(randomUUID());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("returns 400 for a non-UUID id", async () => {
    expect((await del("not-a-uuid")).status).toBe(400);
  });

  it("returns 404 (route hidden) when the caller is not an admin", async () => {
    authAs(await createUser({ displayName: "Caller" })); // a non-admin tries to delete the admin
    // requireAdmin hides admin routes from non-admins behind a 404.
    expect((await del(admin)).status).toBe(404);
    expect(await profileExists(admin)).toBe(true);
  });
});
