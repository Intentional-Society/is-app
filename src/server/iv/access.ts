import type { User } from "@supabase/supabase-js";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { type Access, type AccessInput, audienceToKeys, keysToAccess } from "@/lib/access";
import type { IVDashboardConfig, IVViewerContext } from "@/lib/iv/types";
import { INTENTIONAL_VENTURES_FEATURE } from "@/lib/program-features";

import { canSee, resolveAccessKeys, visibleToViewer } from "../access";
import { hasAdminPowers } from "../auth-middleware";
import { db } from "../db";
import { profilePrograms, programFeatures, programs } from "../schema";
import { ivEntities, ivProfileExtensions } from "./schema";

export type ResolvedIVProgram = {
  id: string;
  slug: string;
  name: string;
};

export type ResolvedIVViewer = IVViewerContext & {
  userId: string;
  dashboardConfig: IVDashboardConfig | null;
  // The viewer's access keys (docs/design-access-control.md).
  accessKeys: string[];
};

// Active (unarchived) programs with the `intentional-ventures` feature
// attached, oldest first. Attachment is how code finds the IV program: slugs
// are editable and prod ids are random (docs/design-programs.md).
export const listIVPrograms = (): Promise<ResolvedIVProgram[]> =>
  db
    .select({
      id: programs.id,
      slug: programs.slug,
      name: programs.name,
    })
    .from(programs)
    .innerJoin(programFeatures, eq(programFeatures.programId, programs.id))
    .where(and(eq(programFeatures.featureKey, INTENTIONAL_VENTURES_FEATURE), isNull(programs.archivedAt)))
    .orderBy(asc(programs.createdAt));

// The IV platform serves one program. The feature is single-program
// (src/lib/program-features.ts), so admins can't attach it to a second.
export async function resolveIVProgram(): Promise<ResolvedIVProgram | null> {
  return (await listIVPrograms())[0] ?? null;
}

export async function isActiveParticipant(programId: string, userId: string): Promise<boolean> {
  const [membership] = await db
    .select({ leftAt: profilePrograms.leftAt })
    .from(profilePrograms)
    .where(and(eq(profilePrograms.programId, programId), eq(profilePrograms.profileId, userId)));
  return Boolean(membership && membership.leftAt === null);
}

export async function resolveIVViewer(program: ResolvedIVProgram | null, user: User): Promise<ResolvedIVViewer> {
  const [accessKeys, isSiteAdmin, isParticipant, ext] = await Promise.all([
    resolveAccessKeys(user.id),
    hasAdminPowers(user),
    program !== null && isActiveParticipant(program.id, user.id),
    program && loadExtension(program.id, user.id),
  ]);
  const isIVAdmin = isSiteAdmin || (isParticipant && ext?.ivRole === "admin");
  return {
    userId: user.id,
    programId: program?.id ?? null,
    programSlug: program?.slug ?? null,
    tier: isIVAdmin ? "iv_admin" : isParticipant ? "iv_participant" : "is_member",
    isParticipant,
    isIVAdmin,
    dashboardConfig: ext?.dashboardConfig ?? null,
    accessKeys,
  };
}

async function loadExtension(programId: string, profileId: string) {
  const [ext] = await db
    .select({ ivRole: ivProfileExtensions.ivRole, dashboardConfig: ivProfileExtensions.dashboardConfig })
    .from(ivProfileExtensions)
    .where(and(eq(ivProfileExtensions.programId, programId), eq(ivProfileExtensions.profileId, profileId)));
  return ext ?? null;
}

// Visibility of IV objects, IV-program events included, follows their
// `visible_to` keys with the IV-admin rule (docs/design-access-control.md).
export const canSeeIV = (viewer: ResolvedIVViewer, row: { visibleTo: readonly string[]; createdBy: string | null }) =>
  canSee(viewer, row, { adminBypass: true });

export const ivVisibleTo = (viewer: ResolvedIVViewer, columns: { visibleTo: AnyPgColumn; createdBy: AnyPgColumn }) =>
  visibleToViewer(viewer, columns, { adminBypass: true });

// The access the API reports for a stored key list.
export const ivAccessOf = (viewer: ResolvedIVViewer, visibleTo: readonly string[]): Access =>
  keysToAccess(visibleTo, viewer.programId);

// Turns an authoring preset into keys. "entities" must name spaces in the
// viewer's IV program (`selfEntityId` stands in when none are named);
// anything else is invalid input.
export async function ivVisibleToFromInput(
  viewer: ResolvedIVViewer,
  { audience, entityIds = [] }: AccessInput,
  opts: { selfEntityId?: string } = {},
): Promise<string[] | null> {
  if (!viewer.programId) return null;
  let ids: string[] = [];
  if (audience === "entities") {
    ids = [...new Set(entityIds)];
    if (ids.length === 0 && opts.selfEntityId) ids = [opts.selfEntityId];
    if (ids.length === 0) return null;
    // The entity itself may not exist yet (create); every other id must.
    const others = ids.filter((id) => id !== opts.selfEntityId);
    if (others.length > 0) {
      const rows = await db
        .select({ id: ivEntities.id })
        .from(ivEntities)
        .where(and(eq(ivEntities.programId, viewer.programId), inArray(ivEntities.id, others)));
      if (rows.length !== others.length) return null;
    }
  }
  return audienceToKeys(audience, { programId: viewer.programId, entityIds: ids });
}

export function canEditEntity(opts: {
  role: string | null;
  createdBy: string | null;
  viewer: ResolvedIVViewer;
}): boolean {
  if (opts.viewer.isIVAdmin) return true;
  if (!opts.viewer.userId) return false;
  if (opts.role === "owner" || opts.role === "co_host") return true;
  return opts.createdBy === opts.viewer.userId;
}
