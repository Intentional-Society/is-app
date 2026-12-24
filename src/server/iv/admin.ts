import { and, asc, eq, isNull } from "drizzle-orm";

import type { IVAdminMemberRow, IVRole } from "@/lib/iv/types";
import { createWidget, type IVWidgetType } from "@/lib/iv/widgets";

import { attachAvatarUrls } from "../avatars";
import { isParticipantOf } from "../conditions";
import { db } from "../db";
import { addParticipant } from "../programs";
import { profilePrograms, profiles } from "../schema";
import { isActiveParticipant, type ResolvedIVViewer } from "./access";
import { ivEntities, ivEntityVersions, ivProfileExtensions } from "./schema";

// IV's participants with their role, by name; or just one of them.
async function loadMembers(programId: string, profileId?: string): Promise<IVAdminMemberRow[]> {
  const rows = await db
    .select({
      id: profiles.id,
      displayName: profiles.displayName,
      slug: profiles.slug,
      avatarPath: profiles.avatarPath,
      ivRole: ivProfileExtensions.ivRole,
      headline: ivProfileExtensions.headline,
      assignedAt: profilePrograms.assignedAt,
    })
    .from(profilePrograms)
    .innerJoin(profiles, eq(profiles.id, profilePrograms.profileId))
    .leftJoin(
      ivProfileExtensions,
      and(
        eq(ivProfileExtensions.profileId, profilePrograms.profileId),
        eq(ivProfileExtensions.programId, profilePrograms.programId),
      ),
    )
    .where(and(isParticipantOf(programId), profileId ? eq(profiles.id, profileId) : undefined))
    .orderBy(asc(profiles.displayName), asc(profilePrograms.assignedAt));

  return (await attachAvatarUrls(rows)).map((row) => ({
    id: row.id,
    displayName: row.displayName,
    slug: row.slug,
    avatarUrl: row.avatarUrl,
    ivRole: row.ivRole === "admin" ? "admin" : "member",
    headline: row.headline,
    assignedAt: row.assignedAt.toISOString(),
  }));
}

export async function listIVAdminMembers(
  viewer: ResolvedIVViewer,
): Promise<{ members: IVAdminMemberRow[] } | { error: "forbidden" | "not_configured" }> {
  if (!viewer.isIVAdmin) return { error: "forbidden" };
  if (!viewer.programId) return { error: "not_configured" };
  return { members: await loadMembers(viewer.programId) };
}

type MemberRole = { ivRole: IVRole; headline?: string | null };

// Changes a participant's role. An omitted headline is left as it is.
export async function updateIVMemberRole(
  viewer: ResolvedIVViewer,
  profileId: string,
  { ivRole, headline }: MemberRole,
): Promise<{ member: IVAdminMemberRow } | { error: "forbidden" | "not_configured" | "not_found" }> {
  if (!viewer.isIVAdmin) return { error: "forbidden" };
  const { programId } = viewer;
  if (!programId) return { error: "not_configured" };
  if (!(await isActiveParticipant(programId, profileId))) return { error: "not_found" };

  const role = { ivRole, ...(headline === undefined ? {} : { headline }) };
  await db
    .insert(ivProfileExtensions)
    .values({ profileId, programId, ...role })
    .onConflictDoUpdate({ target: [ivProfileExtensions.profileId, ivProfileExtensions.programId], set: role });
  const [member] = await loadMembers(programId, profileId);
  return { member };
}

// Adds someone to the program, or finds them in it, and gives them the role.
export async function enrollIVMember(
  viewer: ResolvedIVViewer,
  { profileId, ...role }: MemberRole & { profileId: string },
): ReturnType<typeof updateIVMemberRole> {
  if (!viewer.isIVAdmin) return { error: "forbidden" };
  if (!viewer.programId) return { error: "not_configured" };
  const added = await addParticipant(viewer.programId, profileId);
  if ("error" in added && added.error !== "already_member") return { error: "not_found" };
  return updateIVMemberRole(viewer, profileId, role);
}

export async function injectWidgetGlobally(
  viewer: ResolvedIVViewer,
  input: { entityType: "fund" | "venture"; widgetType: IVWidgetType; title?: string | null },
): Promise<{ updatedCount: number } | { error: "forbidden" | "not_configured" }> {
  if (!viewer.isIVAdmin) return { error: "forbidden" };
  if (!viewer.programId) return { error: "not_configured" };

  const entities = await db
    .select({
      id: ivEntities.id,
      bodyMarkdown: ivEntities.bodyMarkdown,
      widgets: ivEntities.widgets,
    })
    .from(ivEntities)
    .where(
      and(
        eq(ivEntities.programId, viewer.programId),
        eq(ivEntities.entityType, input.entityType),
        isNull(ivEntities.archivedAt),
      ),
    );

  let updatedCount = 0;
  for (const entity of entities) {
    const existingWidgets = entity.widgets ?? [];
    if (existingWidgets.some((w) => w.type === input.widgetType)) {
      continue;
    }

    await db.insert(ivEntityVersions).values({
      entityId: entity.id,
      editedBy: viewer.userId,
      bodyMarkdown: entity.bodyMarkdown,
      widgets: existingWidgets,
    });

    const newWidget = createWidget(input.widgetType, input.entityType);
    if (input.title?.trim()) newWidget.title = input.title.trim();

    await db
      .update(ivEntities)
      .set({
        widgets: [...existingWidgets, newWidget],
        updatedAt: new Date(),
      })
      .where(eq(ivEntities.id, entity.id));

    updatedCount += 1;
  }

  return { updatedCount };
}
