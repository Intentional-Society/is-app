import { type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { PUBLIC_KEY, WEB_KEY } from "@/lib/access";

import { db } from "./db";

// Who can see an object (docs/design-access-control.md).

export type AccessViewer = {
  userId: string | null;
  accessKeys: readonly string[];
  // IV admins see every IV object whose list is non-empty.
  isIVAdmin: boolean;
};

// Every key the user holds: their profile, their current programs, the
// entities they belong to directly or through a program or another entity,
// and the events inviting them directly or through a program. Membership
// nests only through iv_entity_members group rows; archived entities grant
// nothing and pass nothing on. UNION ends the walk on a cycle.
export async function resolveAccessKeys(userId: string | null): Promise<string[]> {
  if (!userId) return [PUBLIC_KEY];
  const rows = (await db.execute(sql`
    WITH RECURSIVE
      my_programs AS (
        SELECT program_id FROM profile_programs
        WHERE profile_id = ${userId} AND left_at IS NULL
      ),
      my_entities(entity_id) AS (
        SELECT m.entity_id
        FROM iv_entity_members m
        JOIN iv_entities e ON e.id = m.entity_id AND e.archived_at IS NULL
        WHERE m.profile_id = ${userId} OR m.member_program_id IN (SELECT program_id FROM my_programs)
        UNION
        SELECT m.entity_id
        FROM iv_entity_members m
        JOIN my_entities mine ON m.member_entity_id = mine.entity_id
        JOIN iv_entities e ON e.id = m.entity_id AND e.archived_at IS NULL
      )
    SELECT 'program:' || program_id AS key FROM my_programs
    UNION ALL
    SELECT 'entity:' || entity_id FROM my_entities
    UNION ALL
    SELECT DISTINCT 'event:' || event_id FROM event_invitees
    WHERE profile_id = ${userId} OR program_id IN (SELECT program_id FROM my_programs)
  `)) as unknown as Array<{ key: string }>;
  return [PUBLIC_KEY, WEB_KEY, `profile:${userId}`, ...rows.map((r) => r.key)];
}

type Visible = { visibleTo: readonly string[]; createdBy: string | null };

// The check, for a row already loaded. The creator always sees their own
// object; `adminBypass` applies the IV-admin rule.
export function canSee(viewer: AccessViewer, row: Visible, opts: { adminBypass: boolean }): boolean {
  if (viewer.userId !== null && row.createdBy === viewer.userId) return true;
  if (opts.adminBypass && viewer.isIVAdmin && row.visibleTo.length > 0) return true;
  return row.visibleTo.some((key) => viewer.accessKeys.includes(key));
}

// The same check as a WHERE condition.
export function visibleToViewer(
  viewer: AccessViewer,
  columns: { visibleTo: AnyPgColumn; createdBy: AnyPgColumn },
  opts: { adminBypass: boolean },
): SQL {
  const keys = sql`ARRAY[${sql.join(
    viewer.accessKeys.map((k) => sql`${k}`),
    sql`, `,
  )}]::text[]`;
  const parts: SQL[] = [sql`${columns.visibleTo} && ${keys}`];
  if (viewer.userId !== null) parts.push(sql`${columns.createdBy} = ${viewer.userId}`);
  if (opts.adminBypass && viewer.isIVAdmin) parts.push(sql`cardinality(${columns.visibleTo}) > 0`);
  return sql`(${sql.join(parts, sql` OR `)})`;
}
