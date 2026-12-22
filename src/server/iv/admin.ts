import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";

import type { IVAdminMemberRow, IVRole } from "@/lib/iv/types";
import { IV_WIDGET_CATALOG, type IVWidgetConfigMap, type IVWidgetInstance, type IVWidgetType } from "@/lib/iv/widgets";

import { attachAvatarUrls } from "../avatars";
import { db } from "../db";
import { profilePrograms, profiles } from "../schema";
import type { ResolvedIVViewer } from "./access";
import { ivEntities, ivEntityVersions, ivProfileExtensions } from "./schema";

export async function listIVAdminMembers(
  viewer: ResolvedIVViewer,
): Promise<{ members: IVAdminMemberRow[] } | { error: "forbidden" | "not_configured" }> {
  if (!viewer.isIVAdmin) return { error: "forbidden" };
  if (!viewer.programId) return { error: "not_configured" };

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
    .where(and(eq(profilePrograms.programId, viewer.programId), isNull(profilePrograms.leftAt)))
    .orderBy(asc(profiles.displayName), asc(profilePrograms.assignedAt));

  const withAvatars = await attachAvatarUrls(rows);
  return {
    members: withAvatars.map((row) => ({
      id: row.id,
      displayName: row.displayName,
      slug: row.slug,
      avatarUrl: row.avatarUrl,
      ivRole: (row.ivRole === "admin" ? "admin" : "member") as IVRole,
      headline: row.headline ?? null,
      assignedAt: row.assignedAt.toISOString(),
    })),
  };
}

async function fetchSingleIVAdminMember(programId: string, profileId: string): Promise<IVAdminMemberRow | null> {
  const [row] = await db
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
    .where(
      and(
        eq(profilePrograms.programId, programId),
        eq(profilePrograms.profileId, profileId),
        isNull(profilePrograms.leftAt),
      ),
    );

  if (!row) return null;
  const [withAvatar] = await attachAvatarUrls([row]);
  return {
    id: withAvatar.id,
    displayName: withAvatar.displayName,
    slug: withAvatar.slug,
    avatarUrl: withAvatar.avatarUrl,
    ivRole: (withAvatar.ivRole === "admin" ? "admin" : "member") as IVRole,
    headline: withAvatar.headline ?? null,
    assignedAt: withAvatar.assignedAt.toISOString(),
  };
}

export async function enrollIVMember(
  viewer: ResolvedIVViewer,
  input: { profileId: string; ivRole: IVRole; headline?: string | null },
): Promise<{ member: IVAdminMemberRow } | { error: "forbidden" | "not_configured" | "not_found" }> {
  if (!viewer.isIVAdmin) return { error: "forbidden" };
  if (!viewer.programId) return { error: "not_configured" };

  const [profile] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, input.profileId));
  if (!profile) return { error: "not_found" };

  await db
    .insert(profilePrograms)
    .values({
      profileId: input.profileId,
      programId: viewer.programId,
    })
    .onConflictDoUpdate({
      target: [profilePrograms.profileId, profilePrograms.programId],
      set: { leftAt: null },
    });

  const cleanHeadline = input.headline !== undefined ? input.headline?.trim() || null : undefined;

  await db
    .insert(ivProfileExtensions)
    .values({
      profileId: input.profileId,
      programId: viewer.programId,
      ivRole: input.ivRole,
      ...(cleanHeadline !== undefined ? { headline: cleanHeadline } : {}),
    })
    .onConflictDoUpdate({
      target: [ivProfileExtensions.profileId, ivProfileExtensions.programId],
      set: {
        ivRole: input.ivRole,
        ...(cleanHeadline !== undefined ? { headline: cleanHeadline } : {}),
        updatedAt: new Date(),
      },
    });

  const member = await fetchSingleIVAdminMember(viewer.programId, input.profileId);
  if (!member) return { error: "not_found" };
  return { member };
}

export async function updateIVMemberRole(
  viewer: ResolvedIVViewer,
  profileId: string,
  input: { ivRole: IVRole; headline?: string | null },
): Promise<{ member: IVAdminMemberRow } | { error: "forbidden" | "not_configured" | "not_found" }> {
  if (!viewer.isIVAdmin) return { error: "forbidden" };
  if (!viewer.programId) return { error: "not_configured" };

  const [membership] = await db
    .select({ profileId: profilePrograms.profileId })
    .from(profilePrograms)
    .where(
      and(
        eq(profilePrograms.programId, viewer.programId),
        eq(profilePrograms.profileId, profileId),
        isNull(profilePrograms.leftAt),
      ),
    );

  if (!membership) return { error: "not_found" };

  const cleanHeadline = input.headline !== undefined ? input.headline?.trim() || null : undefined;

  await db
    .insert(ivProfileExtensions)
    .values({
      profileId,
      programId: viewer.programId,
      ivRole: input.ivRole,
      ...(cleanHeadline !== undefined ? { headline: cleanHeadline } : {}),
    })
    .onConflictDoUpdate({
      target: [ivProfileExtensions.profileId, ivProfileExtensions.programId],
      set: {
        ivRole: input.ivRole,
        ...(cleanHeadline !== undefined ? { headline: cleanHeadline } : {}),
        updatedAt: new Date(),
      },
    });

  const member = await fetchSingleIVAdminMember(viewer.programId, profileId);
  if (!member) return { error: "not_found" };
  return { member };
}

function rawDefaultConfigForWidget(widgetType: IVWidgetType): IVWidgetConfigMap[IVWidgetType] {
  switch (widgetType) {
    case "at_a_glance":
      return { showFinancials: true };
    case "financial_summary":
      return { showBreakdownBars: true };
    case "linked_projects":
      return { filterRelation: "all" };
    case "members_roster":
      return { showRoles: true };
    case "decision_log":
      return { maxItems: 5 };
    case "kanban_board":
      return {
        columns: [
          { id: "todo", title: "To Do", items: [] },
          { id: "in-progress", title: "In Progress", items: [] },
          { id: "done", title: "Done", items: [] },
        ],
      };
    case "meetings_list":
      return { maxItems: 5 };
    case "offers_needs_stub":
      return {};
    case "markdown_callout":
      return { body: "", tone: "neutral" };
    case "network_mini_map":
      return { maxNodes: 20 };
    case "activity_feed":
      return {};
  }
}

function defaultConfigForWidget<T extends IVWidgetType>(widgetType: T): IVWidgetConfigMap[T] {
  return rawDefaultConfigForWidget(widgetType) as unknown as IVWidgetConfigMap[T];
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

  const catalogTitle = IV_WIDGET_CATALOG.find((entry) => entry.type === input.widgetType)?.label;
  const resolvedTitle = input.title?.trim() || catalogTitle;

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

    const newWidget: IVWidgetInstance = {
      id: `${input.widgetType}-${randomUUID().slice(0, 8)}`,
      type: input.widgetType,
      ...(resolvedTitle ? { title: resolvedTitle } : {}),
      config: defaultConfigForWidget(input.widgetType),
    } as IVWidgetInstance;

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
