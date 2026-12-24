import { and, count, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import { accessKey } from "@/lib/access";
import type { IVAtAGlanceStats, IVPortalOverview } from "@/lib/iv/types";
import { defaultDashboardWidgets, type IVWidgetInstance } from "@/lib/iv/widgets";

import { isListed, isParticipantOf } from "../conditions";
import { db } from "../db";
import { events, profilePrograms, profiles } from "../schema";
import { ivAccessOf, ivVisibleTo, type ResolvedIVViewer } from "./access";
import { type ComputedEntityFinancialsMap, computeEntityFinancials } from "./balances";
import { mapDecision, mapIVEvent, selectIVEvents, visibleIVEvents } from "./meetings";
import { ivDecisions, ivEntities, ivEntityMembers, ivProfileExtensions } from "./schema";

async function computeAtAGlanceWithFinancials(
  programId: string,
): Promise<{ stats: IVAtAGlanceStats; financials: ComputedEntityFinancialsMap }> {
  const [[memberCountRow], entityRows, financials] = await Promise.all([
    db
      .select({ value: count() })
      .from(profilePrograms)
      .innerJoin(profiles, eq(profiles.id, profilePrograms.profileId))
      .where(and(isParticipantOf(programId), isListed)),
    db
      .select({
        id: ivEntities.id,
        entityType: ivEntities.entityType,
        stage: ivEntities.stage,
        affiliation: ivEntities.affiliation,
      })
      .from(ivEntities)
      .where(and(eq(ivEntities.programId, programId), isNull(ivEntities.archivedAt))),
    computeEntityFinancials(programId),
  ]);

  let fundsCount = 0;
  let activeFundsCount = 0;
  let venturesCount = 0;
  let internalVenturesCount = 0;
  let externalProjectsCount = 0;
  let seekingFundingCount = 0;
  let totalCommitted = 0;
  let totalAllocated = 0;
  let totalDisbursed = 0;

  for (const row of entityRows) {
    if (row.entityType === "fund") {
      fundsCount++;
      if (row.stage === "active") activeFundsCount++;
      const fin = financials.funds.get(row.id);
      if (fin) {
        totalCommitted += fin.committed;
        totalAllocated += fin.allocated;
        totalDisbursed += fin.disbursed;
      }
    } else if (row.entityType === "venture") {
      venturesCount++;
      if (row.affiliation === "internal_iv") internalVenturesCount++;
      else externalProjectsCount++;
      if (row.stage === "proposal") seekingFundingCount++;
    }
  }

  return {
    stats: {
      activeMembers: Number(memberCountRow?.value ?? 0),
      fundsCount,
      activeFundsCount,
      venturesCount,
      internalVenturesCount,
      externalProjectsCount,
      seekingFundingCount,
      totalCommitted,
      totalAllocated,
      totalDisbursed,
    },
    financials,
  };
}

async function countMembersByEntityIds(entityIds: string[]): Promise<Map<string, number>> {
  if (entityIds.length === 0) return new Map();
  const rows = await db
    .select({
      entityId: ivEntityMembers.entityId,
      total: count(),
    })
    .from(ivEntityMembers)
    .where(and(inArray(ivEntityMembers.entityId, entityIds), isNotNull(ivEntityMembers.profileId)))
    .groupBy(ivEntityMembers.entityId);
  return new Map(rows.map((r) => [r.entityId, Number(r.total)]));
}

// The dashboard, for participants and IV admins (docs/architecture-iv.md, "Viewer
// Tiers"). Anyone else gets it empty, with who they are and which program it is.
export async function getIVPortalOverview(viewer: ResolvedIVViewer): Promise<IVPortalOverview> {
  if (!viewer.programId || (!viewer.isParticipant && !viewer.isIVAdmin)) {
    return {
      viewer: {
        programId: viewer.programId,
        programSlug: viewer.programSlug,
        tier: viewer.tier,
        isParticipant: viewer.isParticipant,
        isIVAdmin: viewer.isIVAdmin,
      },
      stats: {
        activeMembers: 0,
        fundsCount: 0,
        activeFundsCount: 0,
        venturesCount: 0,
        internalVenturesCount: 0,
        externalProjectsCount: 0,
        seekingFundingCount: 0,
        totalCommitted: 0,
        totalAllocated: 0,
        totalDisbursed: 0,
      },
      dashboardWidgets: defaultDashboardWidgets(),
      myEntities: [],
      recentDecisions: [],
      upcomingEvents: [],
    };
  }

  const { stats, financials } = await computeAtAGlanceWithFinancials(viewer.programId);
  const visibleEntities = await db
    .select()
    .from(ivEntities)
    .where(
      and(eq(ivEntities.programId, viewer.programId), isNull(ivEntities.archivedAt), ivVisibleTo(viewer, ivEntities)),
    )
    .orderBy(desc(ivEntities.updatedAt));

  // Spaces the viewer belongs to, directly or through a group, or created.
  const myEntitiesRows = visibleEntities.filter(
    (e) =>
      viewer.accessKeys.includes(accessKey("entity", e.id)) ||
      (viewer.userId !== null && e.createdBy === viewer.userId),
  );
  const displayEntities = (myEntitiesRows.length > 0 ? myEntitiesRows : visibleEntities).slice(0, 6);
  const memberCounts = await countMembersByEntityIds(displayEntities.map((e) => e.id));

  const decisionRows = await db
    .select({
      decision: ivDecisions,
      authorDisplayName: profiles.displayName,
      authorSlug: profiles.slug,
    })
    .from(ivDecisions)
    .leftJoin(profiles, eq(profiles.id, ivDecisions.createdBy))
    .where(and(eq(ivDecisions.programId, viewer.programId), ivVisibleTo(viewer, ivDecisions)))
    .orderBy(desc(ivDecisions.decidedAt))
    .limit(5);

  const eventRows = await selectIVEvents()
    .where(and(visibleIVEvents(viewer, viewer.programId), gte(events.startsAt, sql`now()`)))
    .orderBy(events.startsAt)
    .limit(4);

  const configuredWidgets = viewer.dashboardConfig?.widgets;
  const dashboardWidgets =
    configuredWidgets && configuredWidgets.length > 0 ? configuredWidgets : defaultDashboardWidgets();

  return {
    viewer: {
      programId: viewer.programId,
      programSlug: viewer.programSlug,
      tier: viewer.tier,
      isParticipant: viewer.isParticipant,
      isIVAdmin: viewer.isIVAdmin,
    },
    stats,
    dashboardWidgets,
    myEntities: displayEntities.map((e) => {
      const ventureFin = financials.ventures.get(e.id);
      return {
        id: e.id,
        entityType: e.entityType as IVPortalOverview["myEntities"][number]["entityType"],
        slug: e.slug,
        title: e.title,
        subtitleOrThesis: e.subtitleOrThesis,
        coverImageUrl: e.coverImageUrl,
        themeColor: e.themeColor,
        stage: e.stage as IVPortalOverview["myEntities"][number]["stage"],
        affiliation: e.affiliation as IVPortalOverview["myEntities"][number]["affiliation"],
        access: ivAccessOf(viewer, e.visibleTo),
        metadata: e.metadata ?? {},
        ...(e.entityType === "fund"
          ? { financials: financials.funds.get(e.id) }
          : {
              approvedFunding: ventureFin?.approvedFunding ?? 0,
              disbursedFunding: ventureFin?.disbursedFunding ?? 0,
            }),
        memberCount: memberCounts.get(e.id) ?? 0,
        createdAt: e.createdAt.toISOString(),
        updatedAt: e.updatedAt.toISOString(),
      };
    }),
    recentDecisions: decisionRows.map(({ decision, authorDisplayName, authorSlug }) =>
      mapDecision(
        viewer,
        decision,
        decision.createdBy ? { id: decision.createdBy, displayName: authorDisplayName, slug: authorSlug } : null,
      ),
    ),
    upcomingEvents: eventRows.map(mapIVEvent),
  };
}

export async function updateIVDashboardWidgets(
  viewer: ResolvedIVViewer,
  widgets: IVWidgetInstance[],
): Promise<{ widgets: IVWidgetInstance[] } | { error: "forbidden" | "not_configured" }> {
  if (!viewer.userId || (!viewer.isParticipant && !viewer.isIVAdmin)) {
    return { error: "forbidden" };
  }
  if (!viewer.programId) {
    return { error: "not_configured" };
  }

  const dashboardConfig = { widgets };
  await db
    .insert(ivProfileExtensions)
    .values({
      profileId: viewer.userId,
      programId: viewer.programId,
      dashboardConfig,
    })
    .onConflictDoUpdate({
      target: [ivProfileExtensions.profileId, ivProfileExtensions.programId],
      set: { dashboardConfig },
    });

  return { widgets };
}
