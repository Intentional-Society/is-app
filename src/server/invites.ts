import { randomInt } from "node:crypto";
import { and, asc, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { INVITE_CODE_LENGTH, MAX_SIGNUP_NAME_LENGTH, MIN_NOTE_LENGTH } from "@/lib/invite-limits";
import { isRelationValue, type RelationValue } from "@/lib/relation-value";
import { supabaseAdmin } from "@/lib/supabase/admin";

import { db } from "./db";
import { asObject, NOT_AN_OBJECT, type Parsed } from "./parse";
import { pgError } from "./pg-error";
import { materializeInviteRelations, validateInviteHints } from "./relations";
import { invites, profiles } from "./schema";

// 32 chars, without the confusable I, O, 0 and 1.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
// 32^10 ≈ 1.1e15; the unique constraint catches the rare collision.

const MAX_ACTIVE_INVITES_PER_USER = 50;
const INVITE_LIFETIME_DAYS = 30;
const CODE_ATTEMPTS = 3;

const isCodeCollision = (err: unknown): boolean => pgError(err)?.constraint_name === "invites_code_unique";

export type InviteStatus = "active" | "redeemed" | "revoked" | "expired";

export type InviteForCreator = {
  code: string;
  note: string;
  createdAt: Date;
  expiresAt: Date;
  redeemedAt: Date | null;
  revokedAt: Date | null;
  status: InviteStatus;
};

// randomInt samples uniformly, so there's no modulo bias (which CodeQL flags).
const generateInviteCode = (): string => {
  let out = "";
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
    out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return out;
};

const deriveStatus = (row: { redeemedAt: Date | null; revokedAt: Date | null; expiresAt: Date }): InviteStatus => {
  if (row.redeemedAt) return "redeemed";
  if (row.revokedAt) return "revoked";
  if (row.expiresAt.getTime() <= Date.now()) return "expired";
  return "active";
};

// A POST /api/invites body. createInvite checks the hints against the directory.
export const parseInviteBody = (
  body: unknown,
): Parsed<{ note: string; relationValue?: RelationValue | null; hints?: unknown }> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (typeof obj.note !== "string") return { error: "note must be a string" };
  const note = obj.note.trim();
  if (note.length < MIN_NOTE_LENGTH) return { error: `note must be at least ${MIN_NOTE_LENGTH} characters` };
  const relationValue = obj.relationValue ?? null;
  if (relationValue !== null && !isRelationValue(relationValue)) {
    return { error: "relationValue must be an integer 1..4" };
  }
  return { note, relationValue, hints: obj.hints };
};

// A POST /api/admin/invites body: a multi-use invite. expiresAt is any future
// ISO time, returned normalized; the form defaults it to a week out. A string,
// not a Date, since the RPC client's input type follows this return type.
export const parseMultiUseInviteBody = (body: unknown): Parsed<{ note: string; expiresAt: string }> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if ("relationValue" in obj || "hints" in obj) {
    return { error: "multi-use invites take no relationValue or hints" };
  }
  if (typeof obj.note !== "string") return { error: "note must be a string" };
  const note = obj.note.trim();
  if (note.length < MIN_NOTE_LENGTH) return { error: `note must be at least ${MIN_NOTE_LENGTH} characters` };
  const expiresAt = typeof obj.expiresAt === "string" ? new Date(obj.expiresAt) : null;
  if (!expiresAt || Number.isNaN(expiresAt.getTime())) return { error: "expiresAt must be an ISO date-time" };
  if (expiresAt.getTime() <= Date.now()) return { error: "expiresAt must be in the future" };
  return { note, expiresAt: expiresAt.toISOString() };
};

// Unredeemed, unrevoked and unexpired: the invite can still be redeemed. A
// multi-use invite is never redeemed, so this covers both kinds.
export const isActiveInvite = and(
  isNull(invites.redeemedAt),
  isNull(invites.revokedAt),
  gt(invites.expiresAt, sql`now()`),
);

// Multi-use invites don't count against the per-member cap.
export const countActiveInvitesForCreator = async (createdBy: string): Promise<number> => {
  const [row] = await db
    .select({ c: count() })
    .from(invites)
    .where(and(eq(invites.createdBy, createdBy), eq(invites.multiUse, false), isActiveInvite));
  return row?.c ?? 0;
};

export type CreateInviteResult =
  | { code: string; note: string; expiresAt: Date; relationValue: RelationValue | null; hintCount: number }
  | { error: "too_many_active"; limit: number }
  | {
      error: "invalid_hints";
      reason: "not_an_array" | "non_uuid" | "self" | "duplicate" | "too_many" | "not_a_member";
    };

export const createInvite = async (params: {
  createdBy: string;
  note: string;
  relationValue?: RelationValue | null;
  hints?: unknown;
}): Promise<CreateInviteResult> => {
  const relationValue = params.relationValue ?? null;

  // Before spending an invite slot.
  const hintCheck = await validateInviteHints({ hints: params.hints, inviterId: params.createdBy });
  if ("error" in hintCheck) {
    return { error: "invalid_hints", reason: hintCheck.reason };
  }

  const active = await countActiveInvitesForCreator(params.createdBy);
  if (active >= MAX_ACTIVE_INVITES_PER_USER) {
    return { error: "too_many_active", limit: MAX_ACTIVE_INVITES_PER_USER };
  }

  // The invite and its hints go in one writable-CTE statement, not a
  // db.transaction, which the pooler can silently discard
  // (docs/strategy-db-transactions.md). A code collision fails the whole
  // statement, leaving no orphan hints, and retries.
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    const code = generateInviteCode();
    try {
      const [row] = (await db.execute(sql`
        WITH new_invite AS (
          INSERT INTO invites (code, created_by, note, expires_at, creator_value)
          VALUES (
            ${code},
            ${params.createdBy},
            ${params.note},
            now() + interval '${sql.raw(String(INVITE_LIFETIME_DAYS))} days',
            ${relationValue}
          )
          RETURNING id, code, note, expires_at, creator_value
        ),
        inserted_hints AS (
          INSERT INTO invite_hints (invite_id, ratee_id)
          SELECT new_invite.id, h.ratee_id
          FROM new_invite, unnest(ARRAY[${sql.join(
            hintCheck.ids.map((id) => sql`${id}`),
            sql`, `,
          )}]::uuid[]) AS h(ratee_id)
          RETURNING 1
        )
        SELECT code, note, expires_at AS "expiresAt", creator_value AS "relationValue"
        FROM new_invite
      `)) as unknown as {
        code: string;
        note: string;
        expiresAt: string;
        relationValue: number | null;
      }[];
      return {
        code: row.code,
        note: row.note,
        // db.execute returns timestamptz as a string.
        expiresAt: new Date(row.expiresAt),
        relationValue: row.relationValue as RelationValue | null,
        hintCount: hintCheck.ids.length,
      };
    } catch (err) {
      if (!isCodeCollision(err)) throw err;
    }
  }
  throw new Error("createInvite: exhausted code-generation retries");
};

// Admin-only, enforced by the route.
export const createMultiUseInvite = async (params: {
  createdBy: string;
  note: string;
  expiresAt: Date;
}): Promise<{ code: string; note: string; expiresAt: Date }> => {
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    try {
      const [row] = await db
        .insert(invites)
        .values({ code: generateInviteCode(), multiUse: true, ...params })
        .returning({ code: invites.code, note: invites.note, expiresAt: invites.expiresAt });
      return row;
    } catch (err) {
      if (!isCodeCollision(err)) throw err;
    }
  }
  throw new Error("createMultiUseInvite: exhausted code-generation retries");
};

// The member's own /invites page lists single-use invites only.
export const getInvitesForCreator = async (createdBy: string): Promise<InviteForCreator[]> => {
  const rows = await db
    .select({
      code: invites.code,
      note: invites.note,
      createdAt: invites.createdAt,
      expiresAt: invites.expiresAt,
      redeemedAt: invites.redeemedAt,
      revokedAt: invites.revokedAt,
    })
    .from(invites)
    .where(and(eq(invites.createdBy, createdBy), eq(invites.multiUse, false)))
    .orderBy(desc(invites.createdAt));

  return rows.map((r) => ({ ...r, status: deriveStatus(r) }));
};

export type RevokeInviteResult = { ok: true } | { error: "not_found" | "forbidden" | "already_redeemed" };

export const revokeInvite = async (params: {
  code: string;
  userId: string;
  isAdmin: boolean;
}): Promise<RevokeInviteResult> => {
  const [row] = await db
    .select({
      createdBy: invites.createdBy,
      redeemedAt: invites.redeemedAt,
      revokedAt: invites.revokedAt,
    })
    .from(invites)
    .where(eq(invites.code, params.code));

  if (!row) return { error: "not_found" };
  if (!params.isAdmin && row.createdBy !== params.userId) {
    return { error: "forbidden" };
  }
  if (row.redeemedAt) return { error: "already_redeemed" };
  if (row.revokedAt) return { ok: true }; // Idempotent.

  await db.update(invites).set({ revokedAt: sql`now()` }).where(eq(invites.code, params.code));
  return { ok: true };
};

type Redemption = { code: string; userId: string; displayName: string | null };

// Tells an insert from an upsert's update, so an existing member redeeming a
// later invite isn't treated as new.
const profileWasCreated = sql<boolean>`xmax = 0`;

class InviteSpent extends Error {}

// Signs a member up with a single-use invite. The profile insert and the
// redemption land together: the profile must exist first (redeemed_by references
// it), and an invite spent since the signup check rolls both back. The guarded
// UPDATE's row lock gives concurrent redeemers exactly one winner. Null when the
// invite isn't an active single-use one.
export const redeemSingleUseInvite = async (params: Redemption): Promise<{ created: boolean } | null> => {
  const { code, userId, displayName } = params;
  try {
    return await db.transaction(async (tx) => {
      const [profile] = await tx
        .insert(profiles)
        .values({ id: userId, displayName })
        .onConflictDoUpdate({
          target: profiles.id,
          set: { displayName: sql`coalesce(${profiles.displayName}, excluded.display_name)` },
        })
        .returning({ created: profileWasCreated });

      const [invite] = await tx
        .update(invites)
        .set({ redeemedBy: userId, redeemedAt: sql`now()` })
        .where(and(eq(invites.code, code), eq(invites.multiUse, false), isActiveInvite))
        .returning({ inviteId: invites.id, inviterId: invites.createdBy, relationValue: invites.relationValue });
      if (!invite) throw new InviteSpent();
      const { inviteId, inviterId, relationValue } = invite;

      await tx
        .update(profiles)
        .set({ referredBy: inviterId, referredByInvite: inviteId })
        .where(eq(profiles.id, userId));
      await materializeInviteRelations(tx, { inviteId, inviterId, redeemerId: userId, relationValue });
      return profile;
    });
  } catch (err) {
    if (err instanceof InviteSpent) return null;
    throw err;
  }
};

// Null for an unknown code.
export const isMultiUseCode = async (code: string): Promise<boolean | null> => {
  const [row] = await db.select({ multiUse: invites.multiUse }).from(invites).where(eq(invites.code, code));
  return row ? row.multiUse : null;
};

// Signs a member up with a multi-use invite: one statement, so no
// db.transaction over the pooler (docs/strategy-db-transactions.md). The
// invite row is untouched. An existing profile keeps its referral columns.
// Null when the invite isn't an active multi-use one.
export const redeemMultiUseInvite = async (params: Redemption): Promise<{ created: boolean } | null> => {
  const rows = (await db.execute(sql`
    INSERT INTO profiles (id, display_name, referred_by_invite)
    SELECT ${params.userId}, ${params.displayName}, i.id
    FROM invites i
    WHERE i.code = ${params.code}
      AND i.multi_use
      AND i.revoked_at IS NULL
      AND i.expires_at > now()
    ON CONFLICT (id) DO UPDATE
      SET display_name = coalesce(profiles.display_name, excluded.display_name)
    RETURNING (xmax = 0) AS created
  `)) as unknown as { created: boolean }[];
  return rows.length > 0 ? { created: rows[0].created } : null;
};

export type CheckInviteResult =
  { valid: true; note: string } | { valid: false; reason: "not_found" | Exclude<InviteStatus, "active"> };

export const checkInvite = async (code: string): Promise<CheckInviteResult> => {
  const [row] = await db
    .select({
      note: invites.note,
      redeemedAt: invites.redeemedAt,
      revokedAt: invites.revokedAt,
      expiresAt: invites.expiresAt,
    })
    .from(invites)
    .where(eq(invites.code, code));
  if (!row) return { valid: false, reason: "not_found" };
  const status = deriveStatus(row);
  return status === "active" ? { valid: true, note: row.note } : { valid: false, reason: status };
};

// A POST /api/invites/:code/signup body. GoTrue validates the email's format.
export const parseInviteSignupBody = (body: unknown): Parsed<{ email: string; displayName: string }> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (typeof obj.email !== "string") return { error: "email must be a string" };
  if (typeof obj.displayName !== "string") return { error: "displayName must be a string" };
  const displayName = obj.displayName.trim();
  if (displayName.length > MAX_SIGNUP_NAME_LENGTH) {
    return { error: `displayName must be at most ${MAX_SIGNUP_NAME_LENGTH} characters` };
  }
  return { email: obj.email.trim(), displayName };
};

export type CreateInvitedAccountResult =
  | { ok: true }
  | { error: "invalid_invite"; reason: Extract<CheckInviteResult, { valid: false }>["reason"] }
  | { error: "invalid_email" };

// Creates the auth user for an invited signup. Supabase's own signup is off, so
// this is the only way an account is made (docs/doc-supabase.md). It opens no
// session and leaves the invite unspent: /auth/callback redeems it once the
// emailed link proves the inbox.
export const createInvitedAccount = async (params: {
  code: string;
  email: string;
  displayName: string;
}): Promise<CreateInvitedAccountResult> => {
  const check = await checkInvite(params.code);
  if (!check.valid) return { error: "invalid_invite", reason: check.reason };

  const { error } = await supabaseAdmin.auth.admin.createUser({
    email: params.email,
    // GoTrue treats a sign-in link for an unconfirmed user as a signup, which
    // is off. There is no password, so the link is still the only way in.
    email_confirm: true,
    user_metadata: { displayName: params.displayName || null },
  });
  // An existing account, such as a second try or a member following an invite,
  // goes on to the sign-in link like a new one.
  if (!error || error.code === "email_exists") return { ok: true };
  if (error.code === "validation_failed") return { error: "invalid_email" };
  throw new Error(`createInvitedAccount: auth createUser failed: ${error.message}`);
};

export type AdminInviteRow = {
  id: string;
  code: string;
  note: string;
  multiUse: boolean;
  status: InviteStatus;
  createdAt: string;
  expiresAt: string;
  creatorName: string | null;
  redeemerName: string | null;
  // Multi-use only: the members who signed up with it, oldest first.
  referredNames: (string | null)[];
};

// Every invite, newest first. Left joins, since deleting a profile nulls
// created_by and redeemed_by.
export const listAllInvitesForAdmin = async (): Promise<AdminInviteRow[]> => {
  const creator = alias(profiles, "creator");
  const redeemer = alias(profiles, "redeemer");
  const [rows, referrals] = await Promise.all([
    db
      .select({
        id: invites.id,
        code: invites.code,
        note: invites.note,
        multiUse: invites.multiUse,
        createdAt: invites.createdAt,
        expiresAt: invites.expiresAt,
        redeemedAt: invites.redeemedAt,
        revokedAt: invites.revokedAt,
        creatorName: creator.displayName,
        redeemerName: redeemer.displayName,
      })
      .from(invites)
      .leftJoin(creator, eq(creator.id, invites.createdBy))
      .leftJoin(redeemer, eq(redeemer.id, invites.redeemedBy))
      .orderBy(desc(invites.createdAt)),
    db
      .select({ inviteId: invites.id, name: profiles.displayName })
      .from(profiles)
      .innerJoin(invites, eq(invites.id, profiles.referredByInvite))
      .where(eq(invites.multiUse, true))
      .orderBy(asc(profiles.createdAt)),
  ]);

  const namesByInvite = new Map<string, (string | null)[]>();
  for (const r of referrals) {
    const names = namesByInvite.get(r.inviteId) ?? [];
    names.push(r.name);
    namesByInvite.set(r.inviteId, names);
  }

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    note: r.note,
    multiUse: r.multiUse,
    status: deriveStatus(r),
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    creatorName: r.creatorName,
    redeemerName: r.redeemerName,
    referredNames: namesByInvite.get(r.id) ?? [],
  }));
};

// A hard delete of an unused invite; invite_hints cascade. The RESTRICT key on
// profiles.referred_by_invite backs the in_use check.
export const deleteInvite = async (id: string): Promise<{ ok: true } | { error: "not_found" | "in_use" }> => {
  const [row] = await db.select({ redeemedAt: invites.redeemedAt }).from(invites).where(eq(invites.id, id));
  if (!row) return { error: "not_found" };
  if (row.redeemedAt) return { error: "in_use" };
  const [ref] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.referredByInvite, id)).limit(1);
  if (ref) return { error: "in_use" };

  try {
    const deleted = await db.delete(invites).where(eq(invites.id, id)).returning({ id: invites.id });
    if (deleted.length === 0) return { error: "not_found" };
    return { ok: true };
  } catch (err) {
    // 23503 = foreign_key_violation: a redemption committed after the checks
    // above, and the RESTRICT key refused the delete.
    if (pgError(err)?.code === "23503") return { error: "in_use" };
    throw err;
  }
};
