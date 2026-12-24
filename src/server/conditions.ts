import { and, eq, isNull } from "drizzle-orm";

import { profiles } from "./schema";

// WHERE conditions for rules the whole app shares.

// A member other members may see: not hidden by an admin, not deactivated.
// Admins get no exception outside /admin.
export const isListed = and(eq(profiles.hidden, false), isNull(profiles.deactivatedAt));
