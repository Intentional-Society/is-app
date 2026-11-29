import { randomInt } from "node:crypto";
import { and, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { INVITE_CODE_LENGTH, MIN_NOTE_LENGTH } from "@/lib/invite-limits";
import { isRelationValue, type RelationValue } from "@/lib/relation-value";

import { db } from "./db";
import { asObject, NOT_AN_OBJECT, type Parsed } from "./parse";
import { validateInviteHints } from "./relations";
import { invites, profiles } from "./schema";

// 32 chars, without the confusable I, O, 0 and 1.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
// 32^10 ≈ 1.1e15; the unique constraint catches the rare collision.

const MAX_ACTIVE_INVITES_PER_USER = 50;
const INVITE_LIFETIME_DAYS = 30;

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

// Unredeemed, unrevoked and unexpired: the invite can still be redeemed.
export const isActiveInvite = and(
  isNull(invites.redeemedAt),
  isNull(invites.revokedAt),
  gt(invites.expiresAt, sql`now()`),
);

export const countActiveInvitesForCreator = async (createdBy: string): Promise<number> => {
  const [row] = await db
    .select({ c: count() })
    .from(invites)
    .where(and(eq(invites.createdBy, createdBy), isActiveInvite));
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
  for (let attempt = 0; attempt < 3; attempt++) {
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
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes("invites_code_unique") && !msg.includes("duplicate")) {
        throw err;
      }
    }
  }
  throw new Error("createInvite: exhausted code-generation retries");
};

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
    .where(eq(invites.createdBy, createdBy))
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

export type RedeemInviteResult = { ok: true; inviterId: string | null } | { error: "invalid" };

// Returns the inviter id for referredBy. One guarded UPDATE, so row locking
// gives concurrent callers exactly one success.
export const redeemInvite = async (params: { code: string; userId: string }): Promise<RedeemInviteResult> => {
  const rows = await db
    .update(invites)
    .set({ redeemedBy: params.userId, redeemedAt: sql`now()` })
    .where(and(eq(invites.code, params.code), isActiveInvite))
    .returning({ inviterId: invites.createdBy });

  if (rows.length === 0) return { error: "invalid" };
  return { ok: true, inviterId: rows[0].inviterId };
};

export type CheckInviteResult =
  | { valid: true; note: string }
  | { valid: false; reason: "not_found" | Exclude<InviteStatus, "active"> };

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

export type AdminInviteRow = {
  id: string;
  code: string;
  note: string;
  status: InviteStatus;
  createdAt: string;
  expiresAt: string;
  creatorName: string | null;
  redeemerName: string | null;
};

// Every invite, newest first. Left joins, since deleting a profile nulls
// created_by and redeemed_by.
export const listAllInvitesForAdmin = async (): Promise<AdminInviteRow[]> => {
  const creator = alias(profiles, "creator");
  const redeemer = alias(profiles, "redeemer");
  const rows = await db
    .select({
      id: invites.id,
      code: invites.code,
      note: invites.note,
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
    .orderBy(desc(invites.createdAt));

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    note: r.note,
    status: deriveStatus(r),
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    creatorName: r.creatorName,
    redeemerName: r.redeemerName,
  }));
};

// A hard delete; invite_hints cascade.
export const deleteInvite = async (id: string): Promise<{ ok: true } | { error: "not_found" }> => {
  const deleted = await db.delete(invites).where(eq(invites.id, id)).returning({ id: invites.id });
  if (deleted.length === 0) return { error: "not_found" };
  return { ok: true };
};
