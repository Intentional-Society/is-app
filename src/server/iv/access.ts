import type { User } from "@supabase/supabase-js";
import { and, asc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";

import type {
  IVDashboardConfig,
  IVDocumentVisibility,
  IVViewerContext,
  IVViewerTier,
  IVVisibility,
} from "@/lib/iv/types";
import { INTENTIONAL_VENTURES_FEATURE } from "@/lib/program-features";

import { isE2EAccount } from "../auth-middleware";
import { db } from "../db";
import { eventInvitees, profilePrograms, profiles, programFeatures, programs } from "../schema";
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

// The IV platform serves one program: the oldest one with the feature attached.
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

// Which of these IV-program events the viewer may see, by the event's
// visibility tier (docs/design-events.md). Visitors see public events only.
export async function visibleEventIds(
  viewer: ResolvedIVViewer,
  rows: ReadonlyArray<{ id: string; visibility: string }>,
): Promise<Set<string>> {
  const visible = new Set<string>();
  const inviteeOnly: string[] = [];
  for (const { id, visibility } of rows) {
    if (visibility === "public") visible.add(id);
    else if (visibility === "web" && viewer.tier !== "visitor") visible.add(id);
    else if (visibility === "program" && (viewer.isParticipant || viewer.isIVAdmin)) visible.add(id);
    else if (visibility === "invitees") inviteeOnly.push(id);
  }
  if (inviteeOnly.length > 0 && viewer.userId) {
    for (const id of await listInvitedEventIds(viewer.userId, inviteeOnly)) visible.add(id);
  }
  return visible;
}

// Events among eventIds that invite the user directly or through a program
// they currently participate in.
async function listInvitedEventIds(userId: string, eventIds: string[]): Promise<string[]> {
  const rows = await db
    .selectDistinct({ eventId: eventInvitees.eventId })
    .from(eventInvitees)
    .leftJoin(
      profilePrograms,
      and(
        eq(profilePrograms.programId, eventInvitees.programId),
        eq(profilePrograms.profileId, userId),
        isNull(profilePrograms.leftAt),
      ),
    )
    .where(
      and(
        inArray(eventInvitees.eventId, eventIds),
        or(eq(eventInvitees.profileId, userId), isNotNull(profilePrograms.profileId)),
      ),
    );
  return rows.map((r) => r.eventId);
}
