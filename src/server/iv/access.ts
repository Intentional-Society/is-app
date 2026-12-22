import type { User } from "@supabase/supabase-js";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { type Access, audienceToKeys, isAccessAudience, isAccessKey, keysToAccess, PUBLIC_KEY } from "@/lib/access";
import type { IVDashboardConfig, IVViewerContext, IVViewerTier } from "@/lib/iv/types";
import { INTENTIONAL_VENTURES_FEATURE } from "@/lib/program-features";

import { canSee, resolveAccessKeys, visibleToViewer } from "../access";
import { isE2EAccount } from "../auth-middleware";
import { db } from "../db";
import { profilePrograms, profiles, programFeatures, programs } from "../schema";
import { ivEntities, ivProfileExtensions } from "./schema";

export type ResolvedIVProgram = {
  id: string;
  slug: string;
  name: string;
};

export type ResolvedIVViewer = IVViewerContext & {
  userId: string | null;
  isSiteAdmin: boolean;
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

export async function resolveIVViewer(program: ResolvedIVProgram | null, user: User | null): Promise<ResolvedIVViewer> {
  if (!user) {
    return {
      userId: null,
      programId: program?.id ?? null,
      programSlug: program?.slug ?? null,
      tier: "visitor",
      isParticipant: false,
      isIVAdmin: false,
      isSiteAdmin: false,
      dashboardConfig: null,
      accessKeys: [PUBLIC_KEY],
    };
  }

  const accessKeys = await resolveAccessKeys(user.id);
  const [profile] = await db
    .select({
      isAdmin: profiles.isAdmin,
      hidden: profiles.hidden,
      deactivatedAt: profiles.deactivatedAt,
    })
    .from(profiles)
    .where(eq(profiles.id, user.id));

  const isSiteAdmin = Boolean(profile?.isAdmin) && !isE2EAccount(user);

  if (!program) {
    return {
      userId: user.id,
      programId: null,
      programSlug: null,
      tier: isSiteAdmin ? "iv_admin" : "is_member",
      isParticipant: false,
      isIVAdmin: isSiteAdmin,
      isSiteAdmin,
      dashboardConfig: null,
      accessKeys,
    };
  }

  const isParticipant = await isActiveParticipant(program.id, user.id);

  const [ext] = await db
    .select({
      ivRole: ivProfileExtensions.ivRole,
      dashboardConfig: ivProfileExtensions.dashboardConfig,
    })
    .from(ivProfileExtensions)
    .where(and(eq(ivProfileExtensions.programId, program.id), eq(ivProfileExtensions.profileId, user.id)));

  const isIVAdmin = isSiteAdmin || (isParticipant && ext?.ivRole === "admin");

  let tier: IVViewerTier = "is_member";
  if (isIVAdmin) tier = "iv_admin";
  else if (isParticipant) tier = "iv_participant";

  return {
    userId: user.id,
    programId: program.id,
    programSlug: program.slug,
    tier,
    isParticipant,
    isIVAdmin,
    isSiteAdmin,
    dashboardConfig: ext?.dashboardConfig ?? null,
    accessKeys,
  };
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
  input: unknown,
  opts: { selfEntityId?: string } = {},
): Promise<string[] | null> {
  if (!viewer.programId || !input || typeof input !== "object") return null;
  const { audience, entityIds } = input as { audience?: unknown; entityIds?: unknown };
  if (!isAccessAudience(audience)) return null;
  let ids: string[] = [];
  if (audience === "entities") {
    if (entityIds !== undefined && !Array.isArray(entityIds)) return null;
    ids = [...new Set(((entityIds as unknown[] | undefined) ?? []).filter((id) => typeof id === "string"))] as string[];
    if (ids.length === 0 && opts.selfEntityId) ids = [opts.selfEntityId];
    if (ids.length === 0) return null;
    // The entity itself may not exist yet (create); every other id must.
    const others = ids.filter((id) => id !== opts.selfEntityId);
    if (others.some((id) => !isAccessKey(`entity:${id}`))) return null;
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
