import { and, eq, isNull } from "drizzle-orm";

import { db } from "./db";
import { profilePrograms, programs } from "./schema";

// The IV dashboard (/iv) is for current participants of this program.
export const IV_PROGRAM_SLUG = "iv";

// False when the program is missing or archived, so a wrong slug hides the
// dashboard rather than opening it to everyone.
export const isIvParticipant = async (userId: string): Promise<boolean> => {
  const rows = await db
    .select({ programId: profilePrograms.programId })
    .from(profilePrograms)
    .innerJoin(programs, eq(programs.id, profilePrograms.programId))
    .where(
      and(
        eq(profilePrograms.profileId, userId),
        isNull(profilePrograms.leftAt),
        eq(programs.slug, IV_PROGRAM_SLUG),
        isNull(programs.archivedAt),
      ),
    )
    .limit(1);
  return rows.length > 0;
};
