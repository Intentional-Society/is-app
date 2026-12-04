import { captureException as Sentry_captureException } from "@sentry/nextjs";
import { and, asc, desc, eq, inArray, isNull, ne, notExists, sql } from "drizzle-orm";

import { isUuid } from "./auth-middleware";
import { attachAvatarUrls } from "./avatars";
import { db } from "./db";
import { asObject, NOT_AN_OBJECT, type Parsed } from "./parse";
import { listAttachedFeatureKeys, programExists } from "./program-features";
import { profilePrograms, profiles, programs } from "./schema";

// Programs every new member joins on first sign-in; /welcome/programs says
// "We added one for you" about these.
const AUTO_SUBSCRIBE_SLUGS = ["weekly-web-updates"];

// A missing slug is reported to Sentry and skipped, so a misconfigured list
// never breaks sign-in. Call only for a new profile, or a later sign-in would
// enroll an existing member who never joined. A member who left stays left:
// their row exists, so the insert does nothing.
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

// "Member" means currently joined (left_at IS NULL). Left rows are kept so a
// rejoin preserves the first assigned_at, but they count nowhere.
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

// Archived programs are hidden. signupsOpen lets the client disable Join.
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

  // The facepile's 5 newest members, capped before signing so only rendered
  // faces get signed URLs (#424).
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

// Current participants by display name, with signed avatar URLs.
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
// The public functions own the policy; these two helpers own the mutation.

// Join or rejoin; false if already a member. A rejoin keeps assignedAt. When
// the row is already current, the setWhere makes the conflict a no-op and
// RETURNING comes back empty.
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

// Soft-deletes the current membership; false if there was none.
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

  // An archived program is as unknown as a missing one.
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

// For /programs/[slug]. Archived programs are not_found.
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
      // Attached features (docs/design-programs.md); each one's routes decide
      // who may use it.
      features,
    },
  };
};

// --- Admin program administration (issue #139) ---------------------

const MAX_PROGRAM_NAME = 120;
const MAX_PROGRAM_SLUG = 80;
const MAX_PROGRAM_BLURB = 200;
// Well above any real tag, and index-friendly.
const MAX_BUTTONDOWN_TAG = 100;

// Admin-chosen, independent of the name: lowercase alphanumeric groups joined by
// single hyphens.
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const trimmedString = (value: unknown): string | null => (typeof value === "string" ? value.trim() : null);

// Only the keys present are updated. `archived` stamps or clears archived_at; a
// null buttondownTag opts out of Buttondown sync. Blank text fields become null.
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

// Archived programs included, so admins can re-open them.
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
    // Keeping its own slug is fine.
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
  if (!isUuid(profileId)) return { error: "profile_not_found" };
  if (!(await programExists(programId))) return { error: "program_not_found" };
  const [profile] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, profileId));
  if (!profile) return { error: "profile_not_found" };

  // Admins can add a participant even when signups are closed.
  return (await setMembershipActive(profileId, programId)) ? { ok: true } : { error: "already_member" };
};

// Deletes a program only while it has no current participants. The check is a
// NOT EXISTS on the DELETE itself, so a concurrent join can't slip past it.
// Past members' rows cascade.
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

  // Nothing deleted: re-read to tell missing (404) from occupied (409).
  return (await programExists(programId)) ? { error: "has_participants" } : { error: "not_found" };
};

export const removeParticipant = async (
  programId: string,
  profileId: string,
): Promise<{ ok: true } | { error: "not_found" }> =>
  isUuid(programId) && isUuid(profileId) && (await setMembershipEnded(profileId, programId))
    ? { ok: true }
    : { error: "not_found" };
