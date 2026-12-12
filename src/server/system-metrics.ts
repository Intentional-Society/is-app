import { and, count, countDistinct, desc, eq, isNotNull, isNull, lte, ne, type SQL, sql } from "drizzle-orm";

import { db } from "./db";
import { isActiveInvite } from "./invites";
import { invites, profilePrograms, profiles, programs, relations } from "./schema";

// A funnel over state the app already records. The DB keeps last-touched, not
// history, so sign-in figures are snapshots, not retention curves.
//
// Member-facing (/metrics): the only people named are members who joined by
// invite. Anything about people who haven't joined stays admin-only.
export type SystemMetrics = {
  members: {
    // Excludes hidden and deactivated profiles; `deactivated` counts the latter.
    total: number;
    deactivated: number;
    // Active members who have ever done X, so none can exceed `total`.
    signedAgreements: number;
    updatedProfile: number;
    builtWeb: number;
    setIntention: number;
    joinedProgram: number;
    // new* count sign-ups. signedIn* use last_sign_in_at, the last full sign-in,
    // so a member who only refreshes a live session is undercounted.
    new7d: number;
    new30d: number;
    signedIn7d: number;
    signedIn30d: number;
  };
  invites: {
    // People: members who joined with an invite of either kind, newest first,
    // shown behind the Joined row's "?". Hidden members are excluded.
    joinedNames: { id: string; name: string | null }[];
    // Codes: single-use invites created, then the un-redeemed ones by state.
    created: number;
    pending: number;
    expired: number;
    revoked: number;
  };
};

// Together, the base population of Total Members and every funnel row.
const visible = eq(profiles.hidden, false);
const notDeactivated = isNull(profiles.deactivatedAt);

// Weekly Web Updates is the default newsletter, not a chosen cohort, so a
// member who belongs to nothing else doesn't count as "in a program".
const WEEKLY_WEB_SLUG = "weekly-web-updates";

// Single-use invites only: a multi-use invite is never redeemed, and its
// signups count in joinedNames.
const inviteCount = async (cond?: SQL): Promise<number> => {
  const [row] = await db
    .select({ c: count() })
    .from(invites)
    .where(and(eq(invites.multiUse, false), cond));
  return row?.c ?? 0;
};

const countWhere = (cond: SQL) => sql<number>`count(*) filter (where ${cond})`.mapWith(Number);
const activeWhere = (cond: SQL) => countWhere(sql`${profiles.deactivatedAt} is null and ${cond}`);

export const getSystemMetrics = async (): Promise<SystemMetrics> => {
  const [memberAgg, builtWeb, joinedProgram, signins, joinedNames, invCreated, invPending, invExpired, invRevoked] =
    await Promise.all([
      // One scan over profiles, a count(*) FILTER per figure.
      db
        .select({
          total: countWhere(sql`${profiles.deactivatedAt} is null`),
          deactivated: countWhere(sql`${profiles.deactivatedAt} is not null`),
          signedAgreements: activeWhere(sql`${profiles.lastSignedAgreements} is not null`),
          updatedProfile: activeWhere(sql`${profiles.lastUpdatedProfile} is not null`),
          // A cleared intention is "", not NULL.
          setIntention: activeWhere(sql`btrim(${profiles.currentIntention}) <> ''`),
          new7d: activeWhere(sql`${profiles.createdAt} >= now() - interval '7 days'`),
          new30d: activeWhere(sql`${profiles.createdAt} >= now() - interval '30 days'`),
        })
        .from(profiles)
        .where(visible)
        .then((rows) => rows[0]),
      // builtWeb: active members with a confirmed relation (hints have no value).
      db
        .select({ c: countDistinct(relations.relatorId) })
        .from(relations)
        .innerJoin(profiles, eq(profiles.id, relations.relatorId))
        .where(and(visible, notDeactivated, isNotNull(relations.value)))
        .then((rows) => rows[0]?.c ?? 0),
      // joinedProgram: active members currently in a program besides Weekly Web
      // Updates.
      db
        .select({ c: countDistinct(profilePrograms.profileId) })
        .from(profilePrograms)
        .innerJoin(profiles, eq(profiles.id, profilePrograms.profileId))
        .innerJoin(programs, eq(programs.id, profilePrograms.programId))
        .where(and(visible, notDeactivated, isNull(profilePrograms.leftAt), ne(programs.slug, WEEKLY_WEB_SLUG)))
        .then((rows) => rows[0]?.c ?? 0),
      // Raw SQL, since schema.ts maps only auth.users' id and email. ::int
      // keeps postgres.js from returning the int8 count as a string.
      db
        .execute(sql`
          SELECT
            count(DISTINCT u.id) FILTER (WHERE u.last_sign_in_at >= now() - interval '7 days')::int AS in7,
            count(DISTINCT u.id) FILTER (WHERE u.last_sign_in_at >= now() - interval '30 days')::int AS in30
          FROM auth.users u
          JOIN public.profiles p ON p.id = u.id
          WHERE p.hidden = false AND p.deactivated_at IS NULL
        `)
        .then((rows) => (rows as unknown as { in7: number; in30: number }[])[0]),
      db
        .select({ id: profiles.id, name: profiles.displayName })
        .from(profiles)
        .where(and(isNotNull(profiles.referredByInvite), visible))
        .orderBy(desc(profiles.createdAt)),
      inviteCount(),
      // The un-redeemed invites; counts only.
      inviteCount(isActiveInvite),
      inviteCount(and(isNull(invites.redeemedAt), isNull(invites.revokedAt), lte(invites.expiresAt, sql`now()`))),
      inviteCount(and(isNull(invites.redeemedAt), isNotNull(invites.revokedAt))),
    ]);

  return {
    members: {
      ...memberAgg,
      builtWeb,
      joinedProgram,
      signedIn7d: signins?.in7 ?? 0,
      signedIn30d: signins?.in30 ?? 0,
    },
    invites: {
      joinedNames,
      created: invCreated,
      pending: invPending,
      expired: invExpired,
      revoked: invRevoked,
    },
  };
};
