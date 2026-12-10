import { and, asc, count, eq, sql } from "drizzle-orm";

import { supabaseAdmin } from "@/lib/supabase/admin";

import { isUuid } from "./auth-middleware";
import { attachAvatarUrls, clearAvatar } from "./avatars";
import { db } from "./db";
import { comments, invites, profiles, reactions, wishes } from "./schema";
import { E2E_EMAILS } from "./test-reset";

export type AdminMember = {
  id: string;
  displayName: string | null;
  slug: string | null;
  avatarUrl: string | null;
  location: string | null;
  isAdmin: boolean;
  createdAt: string;
};

export const listMembersAdmin = async (): Promise<AdminMember[]> => {
  const rows = await db
    .select({
      id: profiles.id,
      displayName: profiles.displayName,
      slug: profiles.slug,
      avatarPath: profiles.avatarPath,
      location: profiles.location,
      isAdmin: profiles.isAdmin,
      createdAt: profiles.createdAt,
    })
    .from(profiles)
    .orderBy(asc(profiles.displayName), asc(profiles.id));

  const withUrls = await attachAvatarUrls(rows);
  return withUrls.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
};

// Everyone who should get mail (not hidden, deactivated or e2e), optionally
// limited to a program's current participants. Raw SQL, as in
// signins-admin.ts.
export const listActiveMemberEmails = async (programId?: string): Promise<string[]> => {
  if (programId !== undefined && !isUuid(programId)) return [];
  const inProgram = programId
    ? sql`JOIN public.profile_programs pp ON pp.profile_id = p.id AND pp.program_id = ${programId}::uuid AND pp.left_at IS NULL`
    : sql``;
  const rows = (await db.execute(sql`
    SELECT u.email
    FROM auth.users u
    JOIN public.profiles p ON p.id = u.id
    ${inProgram}
    WHERE p.hidden = false
      AND p.deactivated_at IS NULL
      AND u.email NOT IN ${E2E_EMAILS}
    ORDER BY lower(u.email), u.email
  `)) as unknown as { email: string }[];
  return rows.map((r) => r.email);
};

export const setAdminStatus = async (
  targetId: string,
  isAdmin: boolean,
  requesterId: string,
): Promise<{ ok: true } | { error: "not_found" | "self_demotion" | "last_admin" }> => {
  if (!isAdmin && targetId === requesterId) return { error: "self_demotion" };

  const [target] = await db
    .select({ id: profiles.id, isAdmin: profiles.isAdmin })
    .from(profiles)
    .where(eq(profiles.id, targetId));
  if (!target) return { error: "not_found" };

  // At least one admin must remain. Check and update are separate statements
  // (docs/strategy-db-transactions.md), so two concurrent demotions could both
  // pass; acceptable for a small, trusted admin set.
  if (!isAdmin && target.isAdmin) {
    const [{ adminCount }] = await db.select({ adminCount: count() }).from(profiles).where(eq(profiles.isAdmin, true));
    if (adminCount <= 1) return { error: "last_admin" };
  }

  await db.update(profiles).set({ isAdmin }).where(eq(profiles.id, targetId));
  return { ok: true };
};

// Removes the avatar, the profile (cascading memberships, relations and hints,
// and anonymizing invite lineage), then the auth user. The route's requireAdmin
// is the only authorization; this never checks the requester's role. Refuses
// self-delete (members leave by deactivating, and admin-only state is never
// stranded) and fellow admins (demote first), as setAdminStatus does.
export const deleteMemberAccount = async (
  targetId: string,
  requesterId: string,
): Promise<{ ok: true } | { error: "not_found" | "self_delete" | "is_admin" }> => {
  if (targetId === requesterId) return { error: "self_delete" };

  const [target] = await db
    .select({ id: profiles.id, isAdmin: profiles.isAdmin })
    .from(profiles)
    .where(eq(profiles.id, targetId));
  if (!target) return { error: "not_found" };
  if (target.isAdmin) return { error: "is_admin" };

  // Order matters: clearAvatar reads the profile, and the profile must go
  // before the auth user (ON DELETE NO ACTION). Each delete is one statement,
  // so no transaction is needed over the pooler.
  await clearAvatar(targetId);

  // The cascade would null redeemed_by but not redeemed_at, violating
  // invites_redemption_pair and aborting the DELETE, so clear both first. The
  // invite reverts to unredeemed.
  await db.update(invites).set({ redeemedBy: null, redeemedAt: null }).where(eq(invites.redeemedBy, targetId));

  // Polymorphic reactions/comments have no FK to wishes, so a profile cascade
  // (wish ON DELETE CASCADE) won't clean them up. Delete all three atomically in
  // one statement — no orphan window — with explicit wish deletion before the
  // profile DELETE so the lock order (wish → profile) matches updateWish/deleteWish
  // and avoids a deadlock with concurrent wish mutations.
  await db.execute(sql`
    WITH del_reactions AS (
      DELETE FROM reactions
      WHERE reactable_type = 'wishes'
        AND reactable_id IN (SELECT id FROM wishes WHERE author_id = ${targetId}::uuid)
    ),
    del_comments AS (
      DELETE FROM comments
      WHERE commentable_type = 'wishes'
        AND commentable_id IN (SELECT id FROM wishes WHERE author_id = ${targetId}::uuid)
    )
    DELETE FROM wishes WHERE author_id = ${targetId}::uuid
  `);
  await db.delete(profiles).where(eq(profiles.id, targetId));

  const { error } = await supabaseAdmin.auth.admin.deleteUser(targetId);
  // A 404 means already gone, which is success. Any other error surfaces,
  // though the profile is already deleted.
  if (error && error.status !== 404) {
    throw new Error(`deleteMemberAccount: auth deleteUser failed for ${targetId}: ${error.message}`);
  }

  return { ok: true };
};
