import { and, count, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";

import type { IVAtAGlanceStats, IVPortalOverview, IVPublicOverview } from "@/lib/iv/types";
import { defaultDashboardWidgets, type IVWidgetInstance } from "@/lib/iv/widgets";

import { db } from "../db";
import { events, profilePrograms, profiles } from "../schema";
import {
  canViewDocument,
  canViewEntity,
  listUserEntityMemberships,
  type ResolvedIVProgram,
  type ResolvedIVViewer,
} from "./access";
import { type ComputedEntityFinancialsMap, computeEntityFinancials } from "./balances";
import { filterVisibleEvents, isIVProgramEvent, mapIVEvent, selectIVEvents } from "./meetings";
import { ivDecisions, ivDocuments, ivEntities, ivEntityMembers, ivProfileExtensions } from "./schema";

async function computeAtAGlanceWithFinancials(
  programId: string,
): Promise<{ stats: IVAtAGlanceStats; financials: ComputedEntityFinancialsMap }> {
  const [[memberCountRow], entityRows, financials] = await Promise.all([
    db
      .select({ value: count() })
      .from(profilePrograms)
      .innerJoin(profiles, eq(profiles.id, profilePrograms.profileId))
      .where(
        and(
          eq(profilePrograms.programId, programId),
          isNull(profilePrograms.leftAt),
          eq(profiles.hidden, false),
          isNull(profiles.deactivatedAt),
        ),
      ),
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
    .where(inArray(ivEntityMembers.entityId, entityIds))
    .groupBy(ivEntityMembers.entityId);
  return new Map(rows.map((r) => [r.entityId, Number(r.total)]));
}

export async function getIVPublicOverview(program: ResolvedIVProgram | null): Promise<IVPublicOverview> {
  if (!program) {
    return {
      configured: false,
      programSlug: null,
      stats: {
        activeMembers: 0,
        fundsCount: 0,
        venturesCount: 0,
        totalCommitted: 0,
        totalDisbursed: 0,
      },
      featuredEntities: [],
      featuredStories: [],
      upcomingPublicEvents: [],
    };
  }

  const { stats, financials } = await computeAtAGlanceWithFinancials(program.id);

  const entityRows = await db
    .select()
    .from(ivEntities)
    .where(
      and(eq(ivEntities.programId, program.id), eq(ivEntities.visibility, "public"), isNull(ivEntities.archivedAt)),
    )
    .orderBy(desc(ivEntities.updatedAt))
    .limit(6);

  const memberCounts = await countMembersByEntityIds(entityRows.map((e) => e.id));

  const docRows = await db
    .select({
      doc: ivDocuments,
      uploaderDisplayName: profiles.displayName,
      uploaderSlug: profiles.slug,
    })
    .from(ivDocuments)
    .leftJoin(profiles, eq(profiles.id, ivDocuments.uploadedBy))
    .where(and(eq(ivDocuments.programId, program.id), eq(ivDocuments.visibility, "public")))
    .orderBy(desc(ivDocuments.createdAt))
    .limit(4);

  const eventRows = await selectIVEvents()
    .where(and(isIVProgramEvent(program.id), eq(events.visibility, "public"), gte(events.startsAt, sql`now()`)))
    .orderBy(events.startsAt)
    .limit(4);

  return {
    configured: true,
    programSlug: program.slug,
    stats: {
      activeMembers: stats.activeMembers,
      fundsCount: stats.fundsCount,
      venturesCount: stats.venturesCount,
      totalCommitted: stats.totalCommitted,
      totalDisbursed: stats.totalDisbursed,
    },
    featuredEntities: entityRows.map((e) => {
      const ventureFin = financials.ventures.get(e.id);
      return {
        id: e.id,
        entityType: e.entityType as IVPublicOverview["featuredEntities"][number]["entityType"],
        slug: e.slug,
        title: e.title,
        subtitleOrThesis: e.subtitleOrThesis,
        coverImageUrl: e.coverImageUrl,
        themeColor: e.themeColor,
        stage: e.stage as IVPublicOverview["featuredEntities"][number]["stage"],
        affiliation: e.affiliation as IVPublicOverview["featuredEntities"][number]["affiliation"],
        visibility: e.visibility as IVPublicOverview["featuredEntities"][number]["visibility"],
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
    featuredStories: docRows.map(({ doc, uploaderDisplayName, uploaderSlug }) => ({
      id: doc.id,
      slug: doc.slug,
      title: doc.title,
      docType: doc.docType as IVPublicOverview["featuredStories"][number]["docType"],
      markdownContent: doc.markdownContent,
      externalUrl: doc.externalUrl,
      storagePath: doc.storagePath,
      visibility: doc.visibility as IVPublicOverview["featuredStories"][number]["visibility"],
      allowedEntityIds: doc.allowedEntityIds,
      taggedEntityIds: doc.taggedEntityIds,
      eventId: doc.eventId,
      uploadedBy: doc.uploadedBy ? { id: doc.uploadedBy, displayName: uploaderDisplayName, slug: uploaderSlug } : null,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
    })),
    upcomingPublicEvents: eventRows.map(mapIVEvent),
  };
}

export async function getIVPortalOverview(viewer: ResolvedIVViewer): Promise<IVPortalOverview> {
  if (!viewer.programId) {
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
  const memberEntityIds = await listUserEntityMemberships(viewer.userId);

  const allEntities = await db
    .select()
    .from(ivEntities)
    .where(and(eq(ivEntities.programId, viewer.programId), isNull(ivEntities.archivedAt)))
    .orderBy(desc(ivEntities.updatedAt));

  const visibleEntities = allEntities.filter((e) =>
    canViewEntity({
      visibility: e.visibility,
      entityId: e.id,
      createdBy: e.createdBy,
      viewer,
      memberEntityIds,
    }),
  );

  const myEntitiesRows = visibleEntities.filter(
    (e) => memberEntityIds.has(e.id) || (viewer.userId !== null && e.createdBy === viewer.userId),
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
    .where(eq(ivDecisions.programId, viewer.programId))
    .orderBy(desc(ivDecisions.decidedAt))
    .limit(10);

  const visibleDecisions = decisionRows
    .filter(({ decision }) =>
      canViewDocument({
        visibility: decision.visibility,
        allowedEntityIds: [],
        uploadedBy: decision.createdBy,
        viewer,
        memberEntityIds,
      }),
    )
    .slice(0, 5);

  const eventRows = await selectIVEvents()
    .where(and(isIVProgramEvent(viewer.programId), gte(events.startsAt, sql`now()`)))
    .orderBy(events.startsAt)
    .limit(8);
  const visibleEvents = (await filterVisibleEvents(viewer, eventRows)).slice(0, 4);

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
        visibility: e.visibility as IVPortalOverview["myEntities"][number]["visibility"],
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
    recentDecisions: visibleDecisions.map(({ decision, authorDisplayName, authorSlug }) => ({
      id: decision.id,
      summary: decision.summary,
      rationale: decision.rationale,
      decidedAt: decision.decidedAt.toISOString(),
      eventId: decision.eventId,
      taggedEntityIds: decision.taggedEntityIds,
      visibility: decision.visibility as IVPortalOverview["recentDecisions"][number]["visibility"],
      createdBy: decision.createdBy
        ? { id: decision.createdBy, displayName: authorDisplayName, slug: authorSlug }
        : null,
    })),
    upcomingEvents: visibleEvents.map(mapIVEvent),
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
