// Lease locks for sync jobs (docs/design-buttondown.md, "Concurrency lock").
// The lease bounds a process that dies holding the lock: once `lockedUntil`
// passes, the next attempt takes over. A table, not advisory locks, because
// the transaction pooler doesn't keep session identity.

import { and, eq, sql } from "drizzle-orm";

import { db } from "./db";
import { syncLocks } from "./schema";

const DEFAULT_LEASE_MS = 10 * 60 * 1000;

// False while anyone, the caller included, holds an unexpired lease.
export const acquireLock = async (
  name: string,
  acquiredBy: string,
  leaseMs: number = DEFAULT_LEASE_MS,
): Promise<boolean> => {
  const result = await db
    .insert(syncLocks)
    .values({
      name,
      acquiredBy,
      // In database time, not Node's.
      lockedUntil: sql`now() + (${leaseMs}::bigint / 1000.0) * interval '1 second'`,
    })
    .onConflictDoUpdate({
      target: syncLocks.name,
      set: {
        acquiredBy: sql`excluded.acquired_by`,
        lockedUntil: sql`excluded.locked_until`,
      },
      // Takes over only an expired lock; otherwise RETURNING comes back empty.
      setWhere: sql`${syncLocks.lockedUntil} < now()`,
    })
    .returning({ name: syncLocks.name });

  return result.length > 0;
};

// Deletes only the caller's own row, so a process that outlived its lease
// can't release a newer run's lock.
export const releaseLock = async (name: string, acquiredBy: string): Promise<void> => {
  await db.delete(syncLocks).where(and(eq(syncLocks.name, name), eq(syncLocks.acquiredBy, acquiredBy)));
};
