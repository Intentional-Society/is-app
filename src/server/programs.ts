import { captureException as Sentry_captureException } from "@sentry/nextjs";
import { and, asc, desc, eq, inArray, isNull, ne, notExists, sql } from "drizzle-orm";

import { isUuid } from "./auth-middleware";
import { attachAvatarUrls } from "./avatars";
import { db } from "./db";
import { asObject, NOT_AN_OBJECT, type Parsed } from "./parse";
import { listAttachedFeatureKeys, programExists } from "./program-features";
import { profilePrograms, profiles, programs } from "./schema";

// Slugs of programs every new member is enrolled in automatically on
// first sign-in. The welcome flow's "We added one for you" copy on
// /welcome/programs points at this list.
const AUTO_SUBSCRIBE_SLUGS = ["weekly-web-updates"];

// Best-effort: subscribe a freshly-created member to the auto-subscribe
// programs. A missing slug is logged to Sentry and skipped rather than
// failing — sign-in shouldn't break over a misconfigured program list,
// and operators can patch the database after the fact. Idempotent via
// onConflictDoNothing, but callers should still gate on "is this a new
// profile" so re-subscribing won't undo a member's opt-out.
export const autoSubscribeNewMember = async (userId: string): Promise<void> => {
  const rows = await db
    .select({ id: programs.id, slug: programs.slug })
    .from(programs)
    .where(inArray(programs.slug, AUTO_SUBSCRIBE_SLUGS));

  const found = new Set(rows.map((r) => r.slug));
  for (const slug of AUTO_SUBSCRIBE_SLUGS) {
    if (!found.has(slug)) {
      Sentry_captureException(new Error(`autoSubscribeNewMember: program slug "${slug}" not found in database`));
    }
  }

  if (rows.length === 0) return;

  await db
    .insert(profilePrograms)
    .values(rows.map((r) => ({ profileId: userId, programId: r.id })))
    .onConflictDoNothing();
};

// "Member" means currently joined (left_at IS NULL). Left memberships stay in
// the table to preserve the original assigned_at as the stable first-joined
// date across rejoin cycles, but they don't count toward member counts, the
// viewer's joined flag, or any roster.
const isCurrent = isNull(profilePrograms.leftAt);

const programColumns = {
  id: programs.id,
  slug: programs.slug,
  name: programs.name,
  blurb: programs.blurb,
  description: programs.description,
  signupsOpen: programs.signupsOpen,
};

// A correlated subquery, fine for a small number of programs. If the table
// grows, refactor to LEFT JOIN + GROUP BY.
const memberCount = sql<number>`(
  SELECT count(*)::int FROM ${profilePrograms}
  WHERE ${profilePrograms.programId} = ${programs.id} AND ${profilePrograms.leftAt} IS NULL
)`;

// Archived programs are hidden — admins manage them via /admin/programs.
// signupsOpen is returned so the client can disable the join button on
// programs that are still listed but not currently accepting joins.
export const listPrograms = async (userId: string) => {
  const rows = await db
    .select({
      ...programColumns,
      memberCount,
      joinedAt: sql<string | null>`(
        SELECT to_json(${profilePrograms.assignedAt}) #>> '{}' FROM ${profilePrograms}
        WHERE ${profilePrograms.programId} = ${programs.id}
          AND ${profilePrograms.profileId} = ${userId}
          AND ${profilePrograms.leftAt} IS NULL
      )`,
    })
    .from(programs)
    .where(isNull(programs.archivedAt))
    .orderBy(programs.name);

  // Up to 5 current members per program for the avatar facepile, newest
  // first. Cap *before* signing so only the faces the card renders get
  // signed (and cached) (#424).
  const avatarRows =
    rows.length > 0
      ? await db
          .select({
            programId: profilePrograms.programId,
            id: profiles.id,
            displayName: profiles.displayName,
            avatarPath: profiles.avatarPath,
          })
          .from(profilePrograms)
          .innerJoin(profiles, eq(profiles.id, profilePrograms.profileId))
          .where(
            and(
              inArray(
                profilePrograms.programId,
                rows.map((r) => r.id),
              ),
              isCurrent,
            ),
          )
          .orderBy(desc(profilePrograms.assignedAt))
      : [];
  const facepiles = Map.groupBy(avatarRows, (r) => r.programId);
  const signed = await attachAvatarUrls([...facepiles.values()].flatMap((faces) => faces.slice(0, 5)));
  const avatarsByProgram = Map.groupBy(signed, (r) => r.programId);

  return rows.map((r) => ({
    ...r,
    joined: r.joinedAt !== null,
    memberAvatars: (avatarsByProgram.get(r.id) ?? []).map(({ id, displayName, avatarUrl }) => ({
      id,
      displayName,
      avatarUrl,
    })),
  }));
};

// The current participants of a program, by display name, with signed
// avatar URLs. The member-facing detail page and the admin drill-down
// render the same roster.
const listParticipants = async (programId: string) => {
  const rows = await db
    .select({
      id: profiles.id,
      slug: profiles.slug,
      displayName: profiles.displayName,
      avatarPath: profiles.avatarPath,
      assignedAt: profilePrograms.assignedAt,
    })
    .from(profilePrograms)
    .innerJoin(profiles, eq(profiles.id, profilePrograms.profileId))
    .where(and(eq(profilePrograms.programId, programId), isCurrent))
    .orderBy(asc(profiles.displayName));
  return (await attachAvatarUrls(rows)).map((r) => ({ ...r, assignedAt: r.assignedAt.toISOString() }));
};

// --- Membership -------------------------------------------------------
//
// joinProgram, leaveProgram, addParticipant and removeParticipant differ in
// their gates and error taxonomy, but each mutation is one of two state
// transitions. These helpers own the mutation; the public functions own the
// policy.

// First-insert or rejoin. Returns true if the row is newly current — an
// INSERT (first-ever join) or an UPDATE clearing leftAt (rejoin) — and
// false if a current row already existed. assignedAt is set on the first
// insert and never touched on rejoin. The conditional DO UPDATE setWhere
// gives the "already a member" signal: when the existing row is already
// current, Postgres treats the conflict as DO NOTHING and RETURNING comes
// back empty.
const setMembershipActive = async (profileId: string, programId: string): Promise<boolean> => {
  const result = await db
    .insert(profilePrograms)
    .values({ profileId, programId })
    .onConflictDoUpdate({
      target: [profilePrograms.profileId, profilePrograms.programId],
      set: { leftAt: null },
      setWhere: sql`${profilePrograms.leftAt} IS NOT NULL`,
    })
    .returning({ profileId: profilePrograms.profileId });
  return result.length > 0;
};

// Soft-delete the current membership. Returns false if there was nothing to
// end (already left, or never joined), which callers report as not_found.
const setMembershipEnded = async (profileId: string, programId: string): Promise<boolean> => {
  const result = await db
    .update(profilePrograms)
    .set({ leftAt: sql`now()` })
    .where(and(eq(profilePrograms.profileId, profileId), eq(profilePrograms.programId, programId), isCurrent))
    .returning({ profileId: profilePrograms.profileId });
  return result.length > 0;
};

export const joinProgram = async (
  userId: string,
  programId: string,
): Promise<{ ok: true } | { error: "not_found" | "already_joined" | "signups_closed" }> => {
  if (!isUuid(programId)) return { error: "not_found" };

  // Archived programs are hidden from members, so joining one by id is
  // treated like joining any other unknown program.
  const [program] = await db
    .select({ archivedAt: programs.archivedAt, signupsOpen: programs.signupsOpen })
    .from(programs)
    .where(eq(programs.id, programId));
  if (!program || program.archivedAt !== null) return { error: "not_found" };
  if (!program.signupsOpen) return { error: "signups_closed" };

  // Self-heal, as GET /api/me does: the profile_programs FK needs a profile
  // row, which a session can lack if the /auth/callback upsert failed.
  await db.insert(profiles).values({ id: userId }).onConflictDoNothing();

  return (await setMembershipActive(userId, programId)) ? { ok: true } : { error: "already_joined" };
};

export const leaveProgram = async (
  userId: string,
  programId: string,
): Promise<{ ok: true } | { error: "not_found" }> =>
  isUuid(programId) && (await setMembershipEnded(userId, programId)) ? { ok: true } : { error: "not_found" };

// The member-facing /programs/[slug] page: one program with its roster and
// a join/leave button for the viewer. Archived programs are not_found here,
// as they are missing from the listing.
export const getProgramBySlug = async (slug: string, viewerId: string) => {
  const [program] = await db
    .select({ ...programColumns, archivedAt: programs.archivedAt })
    .from(programs)
    .where(eq(programs.slug, slug));
  if (!program || program.archivedAt !== null) return { error: "not_found" as const };

  const { archivedAt: _archived, ...fields } = program;
  const [participants, features] = await Promise.all([
    listParticipants(program.id),
    listAttachedFeatureKeys(program.id),
  ]);
  const members = participants.map(({ assignedAt, ...m }) => ({ ...m, joinedAt: assignedAt }));
  const viewer = members.find((m) => m.id === viewerId);

  return {
    program: {
      ...fields,
      memberCount: members.length,
      joined: viewer !== undefined,
      joinedAt: viewer?.joinedAt ?? null,
      members,
      // Keys of the program features attached to this program
      // (docs/design-programs.md). The page renders a section per key; each
      // feature's own routes decide who may use it.
      features,
    },
  };
};

// --- Admin program administration (issue #139) ---------------------
//
// Create/edit programs, manage who is enrolled, and delete empty programs.
// Programs with participants are kept.

const MAX_PROGRAM_NAME = 120;
const MAX_PROGRAM_SLUG = 80;
const MAX_PROGRAM_BLURB = 200;
// Buttondown tag names are short by convention; the cap is well above
// anything Buttondown surfaces in its UI and keeps the column index-friendly.
const MAX_BUTTONDOWN_TAG = 100;

// Slugs are chosen by the admin, independently of the display name: lowercase
// alphanumerics in hyphen-separated groups, with no leading, trailing, or
// doubled hyphens.
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const trimmedString = (value: unknown): string | null => (typeof value === "string" ? value.trim() : null);

// An edit-program body. Every field is optional — only the keys present are
// updated. `archived` true stamps archived_at = now(), false clears it.
// buttondownTag null opts the program out of Buttondown sync; a non-empty
// string is the exact tag to manage. Blank blurb, description and tag
// normalize to null.
export type ProgramUpdate = {
  name?: string;
  slug?: string;
  blurb?: string | null;
  description?: string | null;
  archived?: boolean;
  signupsOpen?: boolean;
  buttondownTag?: string | null;
};

export const parseProgramUpdate = (body: unknown): Parsed<ProgramUpdate> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const result: ProgramUpdate = {};

  if ("name" in obj) {
    const name = trimmedString(obj.name);
    if (!name) return { error: "name must be a non-empty string" };
    if (name.length > MAX_PROGRAM_NAME) return { error: "name is too long" };
    result.name = name;
  }
  if ("slug" in obj) {
    const slug = trimmedString(obj.slug);
    if (!slug) return { error: "slug must be a non-empty string" };
    if (slug.length > MAX_PROGRAM_SLUG) return { error: "slug is too long" };
    if (!SLUG_PATTERN.test(slug)) return { error: "slug must be lowercase letters, numbers, and hyphens" };
    result.slug = slug;
  }
  if ("blurb" in obj) {
    const blurb = trimmedString(obj.blurb);
    if (blurb && blurb.length > MAX_PROGRAM_BLURB) return { error: "blurb is too long" };
    result.blurb = blurb || null;
  }
  if ("description" in obj) result.description = trimmedString(obj.description) || null;
  for (const key of ["archived", "signupsOpen"] as const) {
    if (!(key in obj)) continue;
    const value = obj[key];
    if (typeof value !== "boolean") return { error: `${key} must be a boolean` };
    result[key] = value;
  }
  if ("buttondownTag" in obj) {
    const tag = obj.buttondownTag === null ? "" : trimmedString(obj.buttondownTag);
    if (tag === null) return { error: "buttondownTag must be a string or null" };
    if (tag.length > MAX_BUTTONDOWN_TAG) return { error: "buttondownTag is too long" };
    result.buttondownTag = tag || null;
  }
  return result;
};

export type ProgramCreate = { name: string; slug: string } & Pick<
  ProgramUpdate,
  "blurb" | "description" | "buttondownTag"
>;

// A create-program body: the edit fields, with name and slug required.
// Omitted fields take their column defaults.
export const parseProgramCreate = (body: unknown): Parsed<ProgramCreate> => {
  const parsed = parseProgramUpdate(body);
  if ("error" in parsed) return parsed;
  const { name, slug, blurb, description, buttondownTag } = parsed;
  if (!name) return { error: "name is required" };
  if (!slug) return { error: "slug is required" };
  return { name, slug, blurb, description, buttondownTag };
};

const adminProgramColumns = {
  ...programColumns,
  archivedAt: programs.archivedAt,
  buttondownTag: programs.buttondownTag,
  createdAt: programs.createdAt,
};

const toAdminProgram = <T extends { archivedAt: Date | null; createdAt: Date }>(row: T) => ({
  ...row,
  archivedAt: row.archivedAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

// Every program with its member count, archived ones included so admins can
// re-open them. No per-user membership — admins manage programs, they don't
// join them.
export const listAllProgramsForAdmin = async () => {
  const rows = await db
    .select({ ...adminProgramColumns, memberCount })
    .from(programs)
    .orderBy(asc(programs.name));
  return rows.map(toAdminProgram);
};

export const createProgram = async (input: ProgramCreate) => {
  const [existing] = await db.select({ id: programs.id }).from(programs).where(eq(programs.slug, input.slug));
  if (existing) return { error: "slug_conflict" as const };

  const [row] = await db.insert(programs).values(input).returning(adminProgramColumns);
  return { program: { ...toAdminProgram(row), memberCount: 0 } };
};

export const updateProgram = async (
  programId: string,
  input: ProgramUpdate,
): Promise<{ ok: true } | { error: "not_found" | "slug_conflict" }> => {
  if (!(await programExists(programId))) return { error: "not_found" };

  if (input.slug !== undefined) {
    // Reject a slug a different program already holds; the row keeping
    // its own slug unchanged is fine.
    const [clash] = await db
      .select({ id: programs.id })
      .from(programs)
      .where(and(eq(programs.slug, input.slug), ne(programs.id, programId)));
    if (clash) return { error: "slug_conflict" };
  }

  const { archived, ...columns } = input;
  const update = archived === undefined ? columns : { ...columns, archivedAt: archived ? sql`now()` : null };
  if (Object.keys(update).length > 0) {
    await db.update(programs).set(update).where(eq(programs.id, programId));
  }
  return { ok: true };
};

// A single program with its enrolled participants, for the admin drill-down.
export const getProgramDetail = async (programId: string) => {
  if (!isUuid(programId)) return { error: "not_found" as const };

  const [program] = await db.select(adminProgramColumns).from(programs).where(eq(programs.id, programId));
  if (!program) return { error: "not_found" as const };

  const participants = await listParticipants(programId);
  return { program: { ...toAdminProgram(program), memberCount: participants.length, participants } };
};

export const addParticipant = async (
  programId: string,
  profileId: string,
): Promise<{ ok: true } | { error: "program_not_found" | "profile_not_found" | "already_member" }> => {
  if (!(await programExists(programId))) return { error: "program_not_found" };
  if (!isUuid(profileId)) return { error: "profile_not_found" };
  const [profile] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, profileId));
  if (!profile) return { error: "profile_not_found" };

  // The admin path ignores signupsOpen — admins can add a participant
  // even to a program with closed signups.
  return (await setMembershipActive(profileId, programId)) ? { ok: true } : { error: "already_member" };
};

// Deletes a program only while it has no current participants — the
// guardrail for clearing out test data and mistakes without touching live
// ones. The check rides on the DELETE as a NOT EXISTS subquery so it's
// atomic: a join landing between a separate check and the delete can't slip
// a participant past the FK cascade. Past members don't block the delete;
// the cascade removes their history rows along with the program.
export const deleteProgram = async (
  programId: string,
): Promise<{ ok: true } | { error: "not_found" | "has_participants" }> => {
  if (!isUuid(programId)) return { error: "not_found" };

  const deleted = await db
    .delete(programs)
    .where(
      and(
        eq(programs.id, programId),
        notExists(
          db
            .select({ one: sql`1` })
            .from(profilePrograms)
            .where(and(eq(profilePrograms.programId, programId), isCurrent)),
        ),
      ),
    )
    .returning({ id: programs.id });
  if (deleted.length > 0) return { ok: true };

  // Nothing deleted: the program is either gone or still has current
  // participants. Re-read to tell 404 apart from 409 for the caller.
  return (await programExists(programId)) ? { error: "has_participants" } : { error: "not_found" };
};

export const removeParticipant = async (
  programId: string,
  profileId: string,
): Promise<{ ok: true } | { error: "not_found" }> =>
  isUuid(programId) && isUuid(profileId) && (await setMembershipEnded(profileId, programId))
    ? { ok: true }
    : { error: "not_found" };
