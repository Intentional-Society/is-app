import { randomUUID } from "node:crypto";
import { and, asc, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { isUuid } from "@/lib/guards";
import {
  type Connection,
  fairness,
  groupRepeats,
  MIXER_CADENCES,
  type MixerCadence,
  pairHistory,
  roundName,
  suggestRound,
} from "@/lib/mixer";

import { db } from "./db";
import { asObject, isBoolean, NOT_AN_OBJECT, type Parsed } from "./parse";
import {
  mixerGroupMembers,
  mixerGroups,
  mixerPairings,
  mixerPeople,
  mixerRoundParticipants,
  mixerRounds,
  mixerSettings,
  profilePrograms,
  profiles,
  programs,
} from "./schema";

// The mixer's admin operations (docs/design-mixer.md). The rules themselves
// are pure functions in src/lib/mixer.ts. Each write is a single statement:
// see docs/strategy-db-transactions.md.

export const MIXER_MAX_GROUP_SIZE = 12;
const MAX_NOTES_LENGTH = 2000;
const MAX_PERIOD_LENGTH = 40;
const MAX_PARTICIPANTS = 500;

// ---- Body parsers ----

const isUuidArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(isUuid);
const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

// A trimmed note, null when empty; undefined when the value is not a note.
const asNotes = (v: unknown): string | null | undefined => {
  if (v === null) return null;
  if (typeof v !== "string" || v.length > MAX_NOTES_LENGTH) return undefined;
  return v.trim() || null;
};

export type MixerSettingsInput = { defaultGroupSize: number; cadence: MixerCadence | null };

const isCadence = (v: unknown): v is MixerCadence => MIXER_CADENCES.some((cadence) => cadence === v);

export const parseMixerSettings = (body: unknown): Parsed<MixerSettingsInput> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (!isInt(obj.defaultGroupSize, 2, MIXER_MAX_GROUP_SIZE)) {
    return { error: `defaultGroupSize must be a whole number from 2 to ${MIXER_MAX_GROUP_SIZE}` };
  }
  const cadence = obj.cadence ?? null;
  if (cadence !== null && !isCadence(cadence)) {
    return { error: `cadence must be one of ${MIXER_CADENCES.join(", ")}, or null` };
  }
  return { defaultGroupSize: obj.defaultGroupSize, cadence };
};

export type RoundCreate = { programId: string; period: string; year: number };

export const parseRoundCreate = (body: unknown): Parsed<RoundCreate> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (!isUuid(obj.programId)) return { error: "programId must be a UUID" };
  const period = typeof obj.period === "string" ? obj.period.trim() : "";
  if (period === "" || period.length > MAX_PERIOD_LENGTH) {
    return { error: `period is required, at most ${MAX_PERIOD_LENGTH} characters` };
  }
  if (!isInt(obj.year, 2000, 2100)) return { error: "year must be a whole number from 2000 to 2100" };
  return { programId: obj.programId as string, period, year: obj.year as number };
};

// Members by id, by pasted name, or both; the round's participants become
// the union.
export type ParticipantsInput = { profileIds: string[]; names: string[] };

export const parseParticipants = (body: unknown): Parsed<ParticipantsInput> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const profileIds = obj.profileIds ?? [];
  const names = obj.names ?? [];
  if (!isUuidArray(profileIds)) return { error: "profileIds must be an array of UUIDs" };
  if (!Array.isArray(names) || !names.every((n) => typeof n === "string")) {
    return { error: "names must be an array of strings" };
  }
  if (profileIds.length + names.length > MAX_PARTICIPANTS) return { error: `at most ${MAX_PARTICIPANTS} participants` };
  return { profileIds: [...new Set(profileIds)], names };
};

export type GroupsInput = { groups: string[][] };

export const parseGroups = (body: unknown): Parsed<GroupsInput> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const { groups } = obj;
  const valid =
    Array.isArray(groups) &&
    groups.every((g) => isUuidArray(g) && g.length >= 1 && g.length <= MIXER_MAX_GROUP_SIZE) &&
    groups.length <= MAX_PARTICIPANTS;
  if (!valid) return { error: `groups must be an array of groups of 1 to ${MIXER_MAX_GROUP_SIZE} person ids` };
  return { groups: groups as string[][] };
};

export type PairingUpdate = { met?: boolean; notes?: string | null };

export const parsePairingUpdate = (body: unknown): Parsed<PairingUpdate> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const update: PairingUpdate = {};
  if (obj.met !== undefined) {
    if (!isBoolean(obj.met)) return { error: "met must be a boolean" };
    update.met = obj.met;
  }
  if (obj.notes !== undefined) {
    const notes = asNotes(obj.notes);
    if (notes === undefined) return { error: `notes must be a string of at most ${MAX_NOTES_LENGTH} characters` };
    update.notes = notes;
  }
  if (Object.keys(update).length === 0) return { error: "met or notes is required" };
  return update;
};

export const parseGroupUpdate = (body: unknown): Parsed<{ notes: string | null }> => {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const notes = asNotes(obj.notes);
  if (notes === undefined) return { error: `notes must be a string of at most ${MAX_NOTES_LENGTH} characters` };
  return { notes };
};

// Typed, so a function that infers its return type keeps `"error" in result`
// as a clean discriminator.
const NOT_FOUND: { error: "not_found" } = { error: "not_found" };

// ---- People ----

// A member shows their display name; a record-only person their stored name.
export type MixerPerson = { id: string; profileId: string | null; name: string };

const personColumns = {
  id: mixerPeople.id,
  profileId: mixerPeople.profileId,
  name: sql<string>`coalesce(${profiles.displayName}, ${mixerPeople.name}, '')`,
};

const selectPeople = () =>
  db.select(personColumns).from(mixerPeople).leftJoin(profiles, eq(profiles.id, mixerPeople.profileId));

const uuidList = (ids: string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

// Everyone who has been in a round, for the lookup pickers.
export const listMixerPeople = async (): Promise<MixerPerson[]> =>
  (await selectPeople()).sort((a, b) => a.name.localeCompare(b.name));

// ---- Connections ----

// Every pair who met, across all mixer programs: a not-met pairing is not a
// connection. People are mixer_people ids.
export const listConnections = async (): Promise<Connection[]> => {
  const rows = await db
    .select({
      a: mixerPairings.personAId,
      b: mixerPairings.personBId,
      programName: programs.name,
      period: mixerRounds.period,
      year: mixerRounds.year,
      committedAt: mixerRounds.committedAt,
    })
    .from(mixerPairings)
    .innerJoin(mixerRounds, eq(mixerRounds.id, mixerPairings.roundId))
    .innerJoin(programs, eq(programs.id, mixerRounds.programId))
    .where(eq(mixerPairings.met, true));

  return rows.map((row) => ({
    a: row.a,
    b: row.b,
    round: roundName(row.programName, row.period, row.year),
    at: row.committedAt?.getTime() ?? 0,
  }));
};

// ---- Programs and settings ----

// Mixer programs with their rounds, drafts and the most recent first.
export const listMixerPrograms = async () => {
  const [programRows, roundRows] = await Promise.all([
    db
      .select({
        id: programs.id,
        name: programs.name,
        defaultGroupSize: mixerSettings.defaultGroupSize,
        cadence: sql<MixerCadence | null>`${mixerSettings.cadence}`,
      })
      .from(mixerSettings)
      .innerJoin(programs, eq(programs.id, mixerSettings.programId))
      .orderBy(asc(programs.name)),
    db
      .select()
      .from(mixerRounds)
      .orderBy(sql`${mixerRounds.committedAt} DESC NULLS FIRST`, sql`${mixerRounds.createdAt} DESC`),
  ]);
  return programRows.map((program) => ({
    ...program,
    rounds: roundRows
      .filter((round) => round.programId === program.id)
      .map((round) => ({
        id: round.id,
        name: roundName(program.name, round.period, round.year),
        period: round.period,
        year: round.year,
        committedAt: round.committedAt?.toISOString() ?? null,
      })),
  }));
};

// Makes the program a mixer, or changes its settings.
export const setMixerSettings = async (
  programId: string,
  input: MixerSettingsInput,
): Promise<{ ok: true } | { error: "not_found" }> => {
  const [program] = await db.select({ id: programs.id }).from(programs).where(eq(programs.id, programId));
  if (!program) return { error: "not_found" };
  await db
    .insert(mixerSettings)
    .values({ programId, ...input })
    .onConflictDoUpdate({ target: mixerSettings.programId, set: input });
  return { ok: true };
};

// ---- Rounds ----

type RoundState = { error: "not_found" | "not_draft" } | null;

// Null when the round exists and is still a draft.
const draftState = async (roundId: string): Promise<RoundState> => {
  const [round] = await db
    .select({ committedAt: mixerRounds.committedAt })
    .from(mixerRounds)
    .where(eq(mixerRounds.id, roundId));
  if (!round) return { error: "not_found" };
  return round.committedAt ? { error: "not_draft" } : null;
};

export const createRound = async (
  input: RoundCreate,
  createdBy: string,
): Promise<{ id: string } | { error: "not_found" | "round_exists" }> => {
  const [mixer] = await db
    .select({ programId: mixerSettings.programId })
    .from(mixerSettings)
    .where(eq(mixerSettings.programId, input.programId));
  if (!mixer) return { error: "not_found" };
  const [round] = await db
    .insert(mixerRounds)
    .values({ ...input, createdBy })
    .onConflictDoNothing()
    .returning({ id: mixerRounds.id });
  return round ?? { error: "round_exists" };
};

// Drafts only: a committed round is history.
export const deleteDraftRound = async (roundId: string): Promise<{ ok: true } | NonNullable<RoundState>> => {
  const deleted = await db
    .delete(mixerRounds)
    .where(and(eq(mixerRounds.id, roundId), isNull(mixerRounds.committedAt)))
    .returning({ id: mixerRounds.id });
  if (deleted.length > 0) return { ok: true };
  return (await draftState(roundId)) ?? { error: "not_found" };
};

export const getRound = async (roundId: string) => {
  const [round] = await db
    .select({
      id: mixerRounds.id,
      programId: mixerRounds.programId,
      programName: programs.name,
      period: mixerRounds.period,
      year: mixerRounds.year,
      committedAt: mixerRounds.committedAt,
      defaultGroupSize: mixerSettings.defaultGroupSize,
    })
    .from(mixerRounds)
    .innerJoin(programs, eq(programs.id, mixerRounds.programId))
    .leftJoin(mixerSettings, eq(mixerSettings.programId, mixerRounds.programId))
    .where(eq(mixerRounds.id, roundId));
  if (!round) return NOT_FOUND;

  const [participants, groups, members, pairings] = await Promise.all([
    selectPeople()
      .innerJoin(mixerRoundParticipants, eq(mixerRoundParticipants.personId, mixerPeople.id))
      .where(eq(mixerRoundParticipants.roundId, roundId)),
    db
      .select({ id: mixerGroups.id, position: mixerGroups.position, notes: mixerGroups.notes })
      .from(mixerGroups)
      .where(eq(mixerGroups.roundId, roundId))
      .orderBy(asc(mixerGroups.position)),
    db
      .select({ groupId: mixerGroupMembers.groupId, personId: mixerGroupMembers.personId })
      .from(mixerGroupMembers)
      .innerJoin(mixerGroups, eq(mixerGroups.id, mixerGroupMembers.groupId))
      .where(eq(mixerGroups.roundId, roundId)),
    db
      .select({
        id: mixerPairings.id,
        groupId: mixerPairings.groupId,
        personAId: mixerPairings.personAId,
        personBId: mixerPairings.personBId,
        met: mixerPairings.met,
        notes: mixerPairings.notes,
      })
      .from(mixerPairings)
      .where(eq(mixerPairings.roundId, roundId)),
  ]);

  return {
    round: {
      ...round,
      name: roundName(round.programName, round.period, round.year),
      committedAt: round.committedAt?.toISOString() ?? null,
      defaultGroupSize: round.defaultGroupSize ?? 2,
    },
    participants: participants.sort((a, b) => a.name.localeCompare(b.name)),
    groups: groups.map((group) => ({
      ...group,
      memberIds: members.filter((m) => m.groupId === group.id).map((m) => m.personId),
    })),
    pairings,
  };
};

const participantIds = async (roundId: string): Promise<string[]> =>
  (
    await db
      .select({ personId: mixerRoundParticipants.personId })
      .from(mixerRoundParticipants)
      .where(eq(mixerRoundParticipants.roundId, roundId))
  ).map((row) => row.personId);

// Replaces the draft's participants. Pasted names match member display names
// case-insensitively; a name no member has, or more than one has, comes back
// for the admin to fix. Someone dropped also leaves any draft group.
export const setParticipants = async (
  roundId: string,
  input: ParticipantsInput,
): Promise<
  | { participants: MixerPerson[]; unmatched: string[]; ambiguous: string[] }
  | { error: "not_found" | "not_draft" | "unknown_profile" }
> => {
  const state = await draftState(roundId);
  if (state) return state;

  const members = await db
    .select({ id: profiles.id, displayName: profiles.displayName })
    .from(profiles)
    .where(isNotNull(profiles.displayName));
  const known = new Set(members.map((m) => m.id));
  if (!input.profileIds.every((id) => known.has(id))) return { error: "unknown_profile" };

  const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
  const byName = new Map<string, string[]>();
  for (const m of members)
    byName.set(key(m.displayName ?? ""), [...(byName.get(key(m.displayName ?? "")) ?? []), m.id]);

  const unmatched: string[] = [];
  const ambiguous: string[] = [];
  const profileIds = new Set(input.profileIds);
  for (const name of input.names.map((n) => n.trim()).filter(Boolean)) {
    const hits = byName.get(key(name)) ?? [];
    if (hits.length === 1) profileIds.add(hits[0]);
    else (hits.length === 0 ? unmatched : ambiguous).push(name);
  }

  // A member's mixer_people row is made the first time they join a round.
  // Its own statement, since a row left behind by a failure is harmless.
  if (profileIds.size > 0) {
    await db
      .insert(mixerPeople)
      .values([...profileIds].map((profileId) => ({ profileId })))
      .onConflictDoNothing();
  }
  const wanted = sql`(SELECT id FROM mixer_people WHERE profile_id IN (${
    profileIds.size > 0 ? uuidList([...profileIds]) : sql`NULL`
  }))`;
  await db.execute(sql`
    WITH draft AS (
      SELECT id FROM mixer_rounds WHERE id = ${roundId}::uuid AND committed_at IS NULL
    ), dropped AS (
      DELETE FROM mixer_round_participants
      WHERE round_id IN (SELECT id FROM draft) AND person_id NOT IN ${wanted}
    ), ungrouped AS (
      DELETE FROM mixer_group_members
      WHERE group_id IN (SELECT g.id FROM mixer_groups g JOIN draft ON draft.id = g.round_id)
        AND person_id NOT IN ${wanted}
    )
    INSERT INTO mixer_round_participants (round_id, person_id)
    SELECT draft.id, people.id FROM draft, ${wanted} AS people
    ON CONFLICT DO NOTHING
  `);

  const participants = await selectPeople()
    .innerJoin(mixerRoundParticipants, eq(mixerRoundParticipants.personId, mixerPeople.id))
    .where(eq(mixerRoundParticipants.roundId, roundId));
  return { participants: participants.sort((a, b) => a.name.localeCompare(b.name)), unmatched, ambiguous };
};

// Per group: the pairs who have already met, and the rounds they met in.
export type GroupCheck = { repeats: { a: string; b: string; rounds: string[] }[] };

const checkAgainst = (groups: string[][], connections: Connection[]): GroupCheck[] =>
  groups.map((group) => ({
    repeats: groupRepeats(group, connections).map(([a, b]) => ({
      a,
      b,
      rounds: pairHistory(connections, a, b).rounds,
    })),
  }));

export const checkGroups = async (groups: string[][]): Promise<GroupCheck[]> =>
  checkAgainst(groups, await listConnections());

// Suggested groups for the draft's participants. Nothing is saved.
export const suggestGroups = async (
  roundId: string,
): Promise<{ groups: string[][]; checks: GroupCheck[] } | NonNullable<RoundState>> => {
  const state = await draftState(roundId);
  if (state) return state;
  const [[settings], participants, connections] = await Promise.all([
    db
      .select({ defaultGroupSize: mixerSettings.defaultGroupSize })
      .from(mixerRounds)
      .innerJoin(mixerSettings, eq(mixerSettings.programId, mixerRounds.programId))
      .where(eq(mixerRounds.id, roundId)),
    participantIds(roundId),
    listConnections(),
  ]);
  const { groups } = suggestRound(participants, settings?.defaultGroupSize ?? 2, connections);
  return { groups, checks: checkAgainst(groups, connections) };
};

// Replaces the draft's groups. Everyone must be a participant, in one group.
export const saveGroups = async (
  roundId: string,
  groups: string[][],
): Promise<{ ok: true } | { error: "not_found" | "not_draft" | "not_participant" | "duplicate_person" }> => {
  const state = await draftState(roundId);
  if (state) return state;
  const everyone = groups.flat();
  if (new Set(everyone).size !== everyone.length) return { error: "duplicate_person" };
  const participants = new Set(await participantIds(roundId));
  if (!everyone.every((id) => participants.has(id))) return { error: "not_participant" };

  const rows = groups.flatMap((group, position) => {
    const groupId = randomUUID();
    return group.map((personId) => ({ group_id: groupId, position, person_id: personId }));
  });
  // The new groups and their members go in with the old ones' removal. The
  // member rows' foreign key to the new groups is checked when the statement ends.
  const result = await db.execute(sql`
    WITH draft AS (
      SELECT id FROM mixer_rounds WHERE id = ${roundId}::uuid AND committed_at IS NULL
    ), removed AS (
      DELETE FROM mixer_groups WHERE round_id IN (SELECT id FROM draft)
    ), input AS (
      SELECT x.group_id, x.position, x.person_id
      FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS x(group_id uuid, position int, person_id uuid), draft
    ), added AS (
      INSERT INTO mixer_groups (id, round_id, position)
      SELECT DISTINCT input.group_id, ${roundId}::uuid, input.position FROM input
    ), members AS (
      INSERT INTO mixer_group_members (group_id, person_id)
      SELECT input.group_id, input.person_id FROM input
    )
    SELECT id FROM draft
  `);
  return result.length > 0 ? { ok: true } : { error: "not_draft" };
};

// Marks the draft committed and writes a met pairing for every pair in every
// group, in one statement.
export const commitRound = async (
  roundId: string,
): Promise<{ ok: true } | { error: "not_found" | "not_draft" | "no_groups" | "group_too_small" }> => {
  const state = await draftState(roundId);
  if (state) return state;
  const sizes = await db
    .select({ size: sql<number>`count(${mixerGroupMembers.personId})::int` })
    .from(mixerGroups)
    .leftJoin(mixerGroupMembers, eq(mixerGroupMembers.groupId, mixerGroups.id))
    .where(eq(mixerGroups.roundId, roundId))
    .groupBy(mixerGroups.id);
  if (sizes.length === 0) return { error: "no_groups" };
  if (sizes.some((group) => group.size < 2)) return { error: "group_too_small" };

  // The guards repeat the checks above, for a draft edited in between.
  const result = await db.execute(sql`
    WITH committed AS (
      UPDATE mixer_rounds SET committed_at = now()
      WHERE id = ${roundId}::uuid AND committed_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM mixer_groups g
          WHERE g.round_id = mixer_rounds.id
            AND (SELECT count(*) FROM mixer_group_members m WHERE m.group_id = g.id) < 2
        )
      RETURNING id
    ), paired AS (
      INSERT INTO mixer_pairings (round_id, group_id, person_a_id, person_b_id)
      SELECT committed.id, g.id, a.person_id, b.person_id
      FROM committed
      JOIN mixer_groups g ON g.round_id = committed.id
      JOIN mixer_group_members a ON a.group_id = g.id
      JOIN mixer_group_members b ON b.group_id = g.id AND a.person_id < b.person_id
    )
    SELECT id FROM committed
  `);
  return result.length > 0 ? { ok: true } : { error: "not_draft" };
};

// ---- After a round: who met, and notes ----

export const updatePairing = async (
  id: string,
  update: PairingUpdate,
): Promise<{ ok: true } | { error: "not_found" }> => {
  const updated = await db
    .update(mixerPairings)
    .set(update)
    .where(eq(mixerPairings.id, id))
    .returning({ id: mixerPairings.id });
  return updated.length > 0 ? { ok: true } : { error: "not_found" };
};

export const updateGroupNotes = async (
  id: string,
  notes: string | null,
): Promise<{ ok: true } | { error: "not_found" }> => {
  const updated = await db
    .update(mixerGroups)
    .set({ notes })
    .where(eq(mixerGroups.id, id))
    .returning({ id: mixerGroups.id });
  return updated.length > 0 ? { ok: true } : { error: "not_found" };
};

// ---- Lookup and fairness ----

// Everyone this person was paired with, most recent first, met or not.
export const getPersonHistory = async (personId: string) => {
  const [person] = await selectPeople().where(eq(mixerPeople.id, personId));
  if (!person) return NOT_FOUND;

  const partner = alias(mixerPeople, "partner");
  const partnerProfile = alias(profiles, "partner_profile");
  const rows = await db
    .select({
      pairingId: mixerPairings.id,
      roundId: mixerRounds.id,
      programName: programs.name,
      period: mixerRounds.period,
      year: mixerRounds.year,
      committedAt: mixerRounds.committedAt,
      met: mixerPairings.met,
      notes: mixerPairings.notes,
      partnerId: partner.id,
      partnerProfileId: partner.profileId,
      partnerName: sql<string>`coalesce(${partnerProfile.displayName}, ${partner.name}, '')`,
    })
    .from(mixerPairings)
    .innerJoin(mixerRounds, eq(mixerRounds.id, mixerPairings.roundId))
    .innerJoin(programs, eq(programs.id, mixerRounds.programId))
    .innerJoin(
      partner,
      sql`${partner.id} = CASE WHEN ${mixerPairings.personAId} = ${personId}::uuid
        THEN ${mixerPairings.personBId} ELSE ${mixerPairings.personAId} END`,
    )
    .leftJoin(partnerProfile, eq(partnerProfile.id, partner.profileId))
    .where(or(eq(mixerPairings.personAId, personId), eq(mixerPairings.personBId, personId)))
    .orderBy(sql`${mixerRounds.committedAt} DESC NULLS LAST`);

  return {
    person,
    timesMet: rows.filter((row) => row.met).length,
    pairings: rows.map((row) => ({
      id: row.pairingId,
      roundId: row.roundId,
      round: roundName(row.programName, row.period, row.year),
      met: row.met,
      notes: row.notes,
      partner: { id: row.partnerId, profileId: row.partnerProfileId, name: row.partnerName },
    })),
  };
};

// How often two people met and in which rounds, most recent first.
export const getPairHistory = async (a: string, b: string) => pairHistory(await listConnections(), a, b);

// The program's active participants with their connections across all mixer
// programs. A member who has never been in a round has no personId yet.
export const getFairness = async (programId: string) => {
  const [program] = await db.select({ id: programs.id }).from(programs).where(eq(programs.id, programId));
  if (!program) return NOT_FOUND;

  const [roster, connections] = await Promise.all([
    db
      .select({
        profileId: profiles.id,
        name: sql<string>`coalesce(${profiles.displayName}, '')`,
        personId: mixerPeople.id,
      })
      .from(profilePrograms)
      .innerJoin(profiles, eq(profiles.id, profilePrograms.profileId))
      .leftJoin(mixerPeople, eq(mixerPeople.profileId, profiles.id))
      .where(and(eq(profilePrograms.programId, programId), isNull(profilePrograms.leftAt))),
    listConnections(),
  ]);
  const rows = new Map(
    fairness(
      connections,
      roster.map((member) => member.personId ?? member.profileId),
    ).map((row) => [row.person, row]),
  );
  return {
    roster: roster
      .map((member) => {
        const row = rows.get(member.personId ?? member.profileId);
        return { ...member, timesMet: row?.timesMet ?? 0, lastRound: row?.lastRound ?? null, flag: row?.flag ?? null };
      })
      .sort((x, y) => x.timesMet - y.timesMet || x.name.localeCompare(y.name)),
  };
};
