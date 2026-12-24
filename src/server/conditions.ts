import { and, eq, isNull, type SQL } from "drizzle-orm";

import { profilePrograms, profiles } from "./schema";

// WHERE conditions for rules the whole app shares.

// A member other members may see: not hidden by an admin, not deactivated.
// Admins get no exception outside /admin.
export const isListed = and(eq(profiles.hidden, false), isNull(profiles.deactivatedAt)) as SQL;

// A membership that counts. Leaving a program keeps the row, so a rejoin
// preserves the first assigned_at, and stamps left_at.
export const isCurrentMembership = isNull(profilePrograms.leftAt);

export const isParticipantOf = (programId: string) =>
  and(eq(profilePrograms.programId, programId), isCurrentMembership) as SQL;
