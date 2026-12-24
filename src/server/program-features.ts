import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";

import { isUuid } from "@/lib/guards";
import {
  isProgramFeatureKey,
  PROGRAM_FEATURES,
  type ProgramFeatureDefinition,
  type ProgramFeatureKey,
} from "@/lib/program-features";

import type { ApiVariables } from "./auth-middleware";
import { db } from "./db";
import { profilePrograms, programFeatures, programs } from "./schema";

// Which programs have which features (docs/design-programs.md), and the one
// access check every feature page and route uses, so UI and API agree. The
// registry is src/lib/program-features.ts.

// True when the id names a program, archived or not.
export const programExists = async (programId: string): Promise<boolean> =>
  isUuid(programId) &&
  (await db.select({ id: programs.id }).from(programs).where(eq(programs.id, programId))).length > 0;

// "not_found" for a missing or archived program, or a detached feature. What a non-participant may do is each feature's call.
const getFeatureAccess = async (
  userId: string,
  programId: string,
  featureKey: ProgramFeatureKey,
): Promise<{ participant: boolean } | { error: "not_found" }> => {
  if (!isUuid(programId)) return { error: "not_found" };

  const [row] = await db
    .select({
      archivedAt: programs.archivedAt,
      attached: sql<boolean>`EXISTS (
        SELECT 1 FROM ${programFeatures}
        WHERE ${programFeatures.programId} = ${programs.id}
          AND ${programFeatures.featureKey} = ${featureKey}
      )`,
      participant: sql<boolean>`EXISTS (
        SELECT 1 FROM ${profilePrograms}
        WHERE ${profilePrograms.programId} = ${programs.id}
          AND ${profilePrograms.profileId} = ${userId}
          AND ${profilePrograms.leftAt} IS NULL
      )`,
    })
    .from(programs)
    .where(eq(programs.id, programId));

  if (!row || row.archivedAt !== null || !row.attached) return { error: "not_found" };
  return { participant: row.participant };
};

export type FeatureVariables = ApiVariables & { programId: string; featureParticipant: boolean };

// For routes at /programs/:id/<feature-key>: 404 unless attached, else puts the
// program's id and whether the caller takes part in it on the context.
export const requireProgramFeature =
  (featureKey: ProgramFeatureKey): MiddlewareHandler<{ Variables: FeatureVariables }> =>
  async (c, next) => {
    const programId = c.req.param("id") ?? "";
    const access = await getFeatureAccess(c.get("user").id, programId, featureKey);
    if ("error" in access) return c.json({ error: "not_found" as const }, 404);
    c.set("programId", programId);
    c.set("featureParticipant", access.participant);
    return next();
  };

// After requireProgramFeature, for a route only participants may use.
export const participantsOnly: MiddlewareHandler<{ Variables: FeatureVariables }> = async (c, next) =>
  c.get("featureParticipant") ? next() : c.json({ error: "not_participant" }, 403);

// Keys of the features attached to a program that the code still knows
// about. Retired keys (a row whose key left the registry) are ignored.
export const listAttachedFeatureKeys = async (programId: string): Promise<ProgramFeatureKey[]> => {
  const rows = await db
    .select({ featureKey: programFeatures.featureKey })
    .from(programFeatures)
    .where(eq(programFeatures.programId, programId));
  return rows.map((r) => r.featureKey).filter(isProgramFeatureKey);
};

const SINGLE_PROGRAM_KEYS = PROGRAM_FEATURES.filter((f) => f.singleProgram).map((f) => f.key);

// The single-program features some other program has, archived ones included:
// unarchiving would otherwise bring back a second holder.
const listKeysTakenElsewhere = async (programId: string): Promise<Set<string>> => {
  const rows = await db
    .select({ featureKey: programFeatures.featureKey })
    .from(programFeatures)
    .where(and(inArray(programFeatures.featureKey, SINGLE_PROGRAM_KEYS), ne(programFeatures.programId, programId)));
  return new Set(rows.map((r) => r.featureKey));
};

export type AdminProgramFeature = ProgramFeatureDefinition & { attached: boolean };

// The registry features this program has or could have, for the toggles on
// /admin/programs/[id]. A single-program feature another program has is left
// out, unless this one has it too, so it can still be turned off.
export const listFeaturesForAdmin = async (
  programId: string,
): Promise<{ features: AdminProgramFeature[] } | { error: "not_found" }> => {
  if (!(await programExists(programId))) return { error: "not_found" };
  const attached = new Set(await listAttachedFeatureKeys(programId));
  const taken = await listKeysTakenElsewhere(programId);
  return {
    features: PROGRAM_FEATURES.filter((f) => attached.has(f.key) || !taken.has(f.key)).map((f) => ({
      ...f,
      attached: attached.has(f.key),
    })),
  };
};

// Idempotent attach/detach. Detaching leaves the feature's data in place.
// "in_use" when another program has a single-program feature.
export const setFeatureAttached = async (
  programId: string,
  featureKey: string,
  attached: boolean,
): Promise<{ ok: true } | { error: "not_found" | "unknown_feature" | "in_use" }> => {
  if (!isProgramFeatureKey(featureKey)) return { error: "unknown_feature" };
  if (!(await programExists(programId))) return { error: "not_found" };

  if (attached) {
    if ((await listAttachedFeatureKeys(programId)).includes(featureKey)) return { ok: true };
    if ((await listKeysTakenElsewhere(programId)).has(featureKey)) return { error: "in_use" };
    await db.insert(programFeatures).values({ programId, featureKey }).onConflictDoNothing();
  } else {
    await db
      .delete(programFeatures)
      .where(and(eq(programFeatures.programId, programId), eq(programFeatures.featureKey, featureKey)));
  }
  return { ok: true };
};
