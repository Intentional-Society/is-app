import type { User } from "@supabase/supabase-js";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";

import type {
  IVDashboardConfig,
  IVDocumentVisibility,
  IVViewerContext,
  IVViewerTier,
  IVVisibility,
} from "@/lib/iv/types";
import { DEFAULT_IV_PROGRAM_SLUG, INTENTIONAL_VENTURES_FEATURE } from "@/lib/program-features";

import { isE2EAccount } from "../auth-middleware";
import { db } from "../db";
import { profilePrograms, profiles, programFeatures, programs } from "../schema";
import { ivEntityMembers, ivProfileExtensions } from "./schema";

export type ResolvedIVProgram = {
  id: string;
  slug: string;
  name: string;
};

export type ResolvedIVViewer = IVViewerContext & {
  userId: string | null;
  isSiteAdmin: boolean;
  dashboardConfig: IVDashboardConfig | null;
};

// Resolves the active (unarchived) program that has `intentional-ventures`
// attached in `program_features`, preferring `DEFAULT_IV_PROGRAM_SLUG`.
// Falls back to an active program with slug `"intentional-ventures"` or `"iv"`
// so existing IV program members have access even before feature attachment.
export async function resolveIVProgram(): Promise<ResolvedIVProgram | null> {
  const rows = await db
    .select({
      id: programs.id,
      slug: programs.slug,
      name: programs.name,
    })
    .from(programs)
    .innerJoin(programFeatures, eq(programFeatures.programId, programs.id))
    .where(and(eq(programFeatures.featureKey, INTENTIONAL_VENTURES_FEATURE), isNull(programs.archivedAt)))
    .orderBy(asc(programs.createdAt));

  if (rows.length > 0) {
    return rows.find((r) => r.slug === DEFAULT_IV_PROGRAM_SLUG) ?? rows.find((r) => r.slug === "iv") ?? rows[0];
  }

  const fallbackRows = await db
    .select({
      id: programs.id,
      slug: programs.slug,
      name: programs.name,
    })
    .from(programs)
    .where(and(inArray(programs.slug, [DEFAULT_IV_PROGRAM_SLUG, "iv"]), isNull(programs.archivedAt)))
    .orderBy(asc(programs.createdAt));

  if (fallbackRows.length === 0) return null;
  return fallbackRows.find((r) => r.slug === DEFAULT_IV_PROGRAM_SLUG) ?? fallbackRows[0];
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
    };
  }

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
    };
  }

  const [membership] = await db
    .select({ leftAt: profilePrograms.leftAt })
    .from(profilePrograms)
    .where(and(eq(profilePrograms.programId, program.id), eq(profilePrograms.profileId, user.id)));

  const isParticipant = Boolean(membership && membership.leftAt === null);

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
  };
}

export function visibleScopesForTier(tier: IVViewerTier): IVVisibility[] {
  switch (tier) {
    case "visitor":
      return ["public"];
    case "is_member":
      return ["public", "is_web_public"];
    case "iv_participant":
    case "iv_admin":
      return ["public", "is_web_public", "iv_internal"];
  }
}

export async function listUserEntityMemberships(userId: string | null): Promise<Set<string>> {
  if (!userId) return new Set();
  const rows = await db
    .select({ entityId: ivEntityMembers.entityId })
    .from(ivEntityMembers)
    .where(eq(ivEntityMembers.profileId, userId));
  return new Set(rows.map((r) => r.entityId));
}

export function canViewEntity(opts: {
  visibility: string;
  entityId: string;
  createdBy: string | null;
  viewer: ResolvedIVViewer;
  memberEntityIds: Set<string>;
}): boolean {
  const { visibility, entityId, createdBy, viewer, memberEntityIds } = opts;
  if (visibility === "public") return true;
  if (visibility === "is_web_public") return viewer.tier !== "visitor";
  if (visibility === "iv_internal") return viewer.isParticipant || viewer.isIVAdmin;
  if (visibility === "members_only") {
    return viewer.isIVAdmin || memberEntityIds.has(entityId) || (viewer.userId !== null && createdBy === viewer.userId);
  }
  if (visibility === "private") {
    return memberEntityIds.has(entityId) || (viewer.userId !== null && createdBy === viewer.userId);
  }
  return false;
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

export function canViewDocument(opts: {
  visibility: IVDocumentVisibility | string;
  allowedEntityIds: string[];
  uploadedBy: string | null;
  viewer: ResolvedIVViewer;
  memberEntityIds: Set<string>;
}): boolean {
  const { visibility, allowedEntityIds, uploadedBy, viewer, memberEntityIds } = opts;
  if (visibility === "public") return true;
  if (visibility === "is_web_public") return viewer.tier !== "visitor";
  if (visibility === "iv_internal") return viewer.isParticipant || viewer.isIVAdmin;
  if (visibility === "entity_restricted") {
    if (viewer.isIVAdmin) return true;
    if (!viewer.isParticipant) return false;
    if (viewer.userId !== null && uploadedBy === viewer.userId) return true;
    return allowedEntityIds.some((id) => memberEntityIds.has(id));
  }
  if (visibility === "private") {
    return viewer.userId !== null && uploadedBy === viewer.userId;
  }
  return false;
}
