import { and, count, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";

import {
  IV_AFFILIATIONS,
  IV_ENTITY_STAGES,
  IV_MEMBER_ROLES,
  IV_RELATION_STATUSES,
  IV_RELATION_TYPES,
  IV_VISIBILITIES,
  type IVAffiliation,
  type IVEntityDetail,
  type IVEntityMetadata,
  type IVEntityStage,
  type IVEntitySummary,
  type IVEntityType,
  type IVEntityVersionSummary,
  type IVMemberRole,
  type IVRelationStatus,
  type IVRelationType,
  type IVVisibility,
  isIVActivitySource,
} from "@/lib/iv/types";
import {
  defaultFundWidgets,
  defaultVentureWidgets,
  IV_WIDGET_TYPES,
  type IVWidgetInstance,
  type IVWidgetType,
} from "@/lib/iv/widgets";
import { toSlug } from "@/lib/slug";

import { db } from "../db";
import { profiles } from "../schema";
import {
  canEditEntity,
  canViewDocument,
  canViewEntity,
  listUserEntityMemberships,
  type ResolvedIVViewer,
} from "./access";
import { computeEntityFinancials } from "./balances";
import { ivDecisions, ivEntities, ivEntityMembers, ivEntityRelations, ivEntityVersions, ivSessions } from "./schema";

export type ListEntitiesFilter = {
  viewer: ResolvedIVViewer;
  entityType?: IVEntityType;
  stage?: IVEntityStage;
  affiliation?: IVAffiliation;
};

export type CreateIVEntityInput = {
  entityType: IVEntityType;
  title: string;
  subtitleOrThesis?: string | null;
  bodyMarkdown?: string;
  stage?: IVEntityStage;
  affiliation?: IVAffiliation;
  visibility?: IVVisibility;
  themeColor?: string | null;
  widgets?: IVWidgetInstance[];
  metadata?: IVEntityMetadata;
  coHostIds?: string[];
};

const isOneOf = <T extends string>(allowed: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value);

export function sanitizeWidgets(raw: unknown): IVWidgetInstance[] | null {
  if (!Array.isArray(raw)) return null;
  const out: IVWidgetInstance[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== "string" || rec.id.trim() === "") return null;
    if (!isOneOf(IV_WIDGET_TYPES, rec.type)) return null;
    if (rec.title !== undefined && typeof rec.title !== "string") return null;
    let config =
      rec.config && typeof rec.config === "object" && !Array.isArray(rec.config)
        ? (rec.config as IVWidgetInstance["config"])
        : ({} as IVWidgetInstance["config"]);
    if (rec.type === "activity_feed") {
      // Keep only known source keys; an absent list means every source.
      const raw = (config as { sources?: unknown }).sources;
      config = Array.isArray(raw) ? { sources: [...new Set(raw.filter(isIVActivitySource))] } : {};
    }
    out.push({
      id: rec.id.trim(),
      type: rec.type as IVWidgetType,
      ...(rec.title !== undefined ? { title: rec.title } : {}),
      config,
    } as IVWidgetInstance);
  }
  return out;
}

async function allocateUniqueEntitySlug(programId: string, title: string): Promise<string> {
  const base = toSlug(title) || "iv-space";
  const existing = await db
    .select({ slug: ivEntities.slug })
    .from(ivEntities)
    .where(and(eq(ivEntities.programId, programId), sql`${ivEntities.slug} LIKE ${`${base}%`}`));
  const taken = new Set(existing.map((r) => r.slug));
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) suffix++;
  return `${base}-${suffix}`;
}

export async function createIVEntity(
  viewer: ResolvedIVViewer,
  input: CreateIVEntityInput,
): Promise<{ entity: IVEntitySummary } | { error: "forbidden" | "not_configured" | "invalid_input" }> {
  if (!viewer.programId) return { error: "not_configured" };
  if (!viewer.isParticipant && !viewer.isIVAdmin) return { error: "forbidden" };
  if (!viewer.userId) return { error: "forbidden" };

  const title = input.title.trim();
  if (!title || title.length > 140) return { error: "invalid_input" };

  const slug = await allocateUniqueEntitySlug(viewer.programId, title);
  const widgets =
    input.widgets && input.widgets.length > 0
      ? input.widgets
      : input.entityType === "fund"
        ? defaultFundWidgets()
        : defaultVentureWidgets();

  const stage: IVEntityStage = input.stage && isOneOf(IV_ENTITY_STAGES, input.stage) ? input.stage : "idea";
  const affiliation: IVAffiliation =
    input.affiliation && isOneOf(IV_AFFILIATIONS, input.affiliation) ? input.affiliation : "internal_iv";
  const visibility: IVVisibility =
    input.visibility && isOneOf(IV_VISIBILITIES, input.visibility) ? input.visibility : "iv_internal";
  const bodyMarkdown = input.bodyMarkdown ?? "";

  const [created] = await db
    .insert(ivEntities)
    .values({
      programId: viewer.programId,
      entityType: input.entityType,
      slug,
      title,
      subtitleOrThesis: input.subtitleOrThesis?.trim() || null,
      bodyMarkdown,
      themeColor: input.themeColor?.trim() || null,
      stage,
      affiliation,
      visibility,
      widgets,
      metadata: input.metadata ?? {},
      createdBy: viewer.userId,
    })
    .returning();

  const coHosts = [...new Set((input.coHostIds ?? []).filter((id) => id !== viewer.userId))];
  const memberRows: Array<{ entityId: string; profileId: string; role: IVMemberRole }> = [
    { entityId: created.id, profileId: viewer.userId, role: "owner" },
    ...coHosts.map((profileId) => ({ entityId: created.id, profileId, role: "co_host" as const })),
  ];
  await db.insert(ivEntityMembers).values(memberRows).onConflictDoNothing();

  await db.insert(ivEntityVersions).values({
    entityId: created.id,
    editedBy: viewer.userId,
    bodyMarkdown,
    widgets,
  });

  const financials = await computeEntityFinancials(viewer.programId);
  const ventureFin = financials.ventures.get(created.id);

  return {
    entity: {
      id: created.id,
      entityType: created.entityType as IVEntityType,
      slug: created.slug,
      title: created.title,
      subtitleOrThesis: created.subtitleOrThesis,
      coverImageUrl: created.coverImageUrl,
      themeColor: created.themeColor,
      stage: created.stage as IVEntityStage,
      affiliation: created.affiliation as IVAffiliation,
      visibility: created.visibility as IVVisibility,
      metadata: created.metadata ?? {},
      ...(created.entityType === "fund"
        ? { financials: financials.funds.get(created.id) }
        : {
            approvedFunding: ventureFin?.approvedFunding ?? 0,
            disbursedFunding: ventureFin?.disbursedFunding ?? 0,
          }),
      memberCount: memberRows.length,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    },
  };
}

export async function listIVEntities(filter: ListEntitiesFilter): Promise<IVEntitySummary[]> {
  const { viewer, entityType, stage, affiliation } = filter;
  if (!viewer.programId) return [];

  const conditions = [eq(ivEntities.programId, viewer.programId), isNull(ivEntities.archivedAt)];
  if (entityType) conditions.push(eq(ivEntities.entityType, entityType));
  if (stage) conditions.push(eq(ivEntities.stage, stage));
  if (affiliation) conditions.push(eq(ivEntities.affiliation, affiliation));

  const rows = await db
    .select()
    .from(ivEntities)
    .where(and(...conditions))
    .orderBy(desc(ivEntities.updatedAt));

  const memberEntityIds = await listUserEntityMemberships(viewer.userId);
  const visible = rows.filter((row) =>
    canViewEntity({
      visibility: row.visibility,
      entityId: row.id,
      createdBy: row.createdBy,
      viewer,
      memberEntityIds,
    }),
  );

  if (visible.length === 0) return [];

  const [countRows, financials] = await Promise.all([
    db
      .select({ entityId: ivEntityMembers.entityId, total: count() })
      .from(ivEntityMembers)
      .where(
        inArray(
          ivEntityMembers.entityId,
          visible.map((r) => r.id),
        ),
      )
      .groupBy(ivEntityMembers.entityId),
    computeEntityFinancials(viewer.programId),
  ]);
  const counts = new Map(countRows.map((c) => [c.entityId, Number(c.total)]));

  return visible.map((e) => {
    const ventureFin = financials.ventures.get(e.id);
    return {
      id: e.id,
      entityType: e.entityType as IVEntityType,
      slug: e.slug,
      title: e.title,
      subtitleOrThesis: e.subtitleOrThesis,
      coverImageUrl: e.coverImageUrl,
      themeColor: e.themeColor,
      stage: e.stage as IVEntityStage,
      affiliation: e.affiliation as IVAffiliation,
      visibility: e.visibility as IVEntitySummary["visibility"],
      metadata: e.metadata ?? {},
      ...(e.entityType === "fund"
        ? { financials: financials.funds.get(e.id) }
        : {
            approvedFunding: ventureFin?.approvedFunding ?? 0,
            disbursedFunding: ventureFin?.disbursedFunding ?? 0,
          }),
      memberCount: counts.get(e.id) ?? 0,
      createdAt: e.createdAt.toISOString(),
      updatedAt: e.updatedAt.toISOString(),
    };
  });
}

export async function getIVEntityBySlug(
  viewer: ResolvedIVViewer,
  slug: string,
): Promise<{ entity: IVEntityDetail } | { error: "not_found" }> {
  if (!viewer.programId) return { error: "not_found" };

  const [row] = await db
    .select()
    .from(ivEntities)
    .where(and(eq(ivEntities.programId, viewer.programId), eq(ivEntities.slug, slug), isNull(ivEntities.archivedAt)));

  if (!row) return { error: "not_found" };

  const memberEntityIds = await listUserEntityMemberships(viewer.userId);
  if (
    !canViewEntity({
      visibility: row.visibility,
      entityId: row.id,
      createdBy: row.createdBy,
      viewer,
      memberEntityIds,
    })
  ) {
    return { error: "not_found" };
  }

  const [memberRows, relationRows, decisionRows, sessionRows, financials] = await Promise.all([
    db
      .select({
        id: profiles.id,
        displayName: profiles.displayName,
        slug: profiles.slug,
        role: ivEntityMembers.role,
        joinedAt: ivEntityMembers.joinedAt,
      })
      .from(ivEntityMembers)
      .innerJoin(profiles, eq(profiles.id, ivEntityMembers.profileId))
      .where(eq(ivEntityMembers.entityId, row.id)),
    db
      .select()
      .from(ivEntityRelations)
      .where(or(eq(ivEntityRelations.sourceEntityId, row.id), eq(ivEntityRelations.targetEntityId, row.id))),
    db
      .select({
        decision: ivDecisions,
        authorDisplayName: profiles.displayName,
        authorSlug: profiles.slug,
      })
      .from(ivDecisions)
      .leftJoin(profiles, eq(profiles.id, ivDecisions.createdBy))
      .where(
        and(eq(ivDecisions.programId, viewer.programId), sql`${row.id}::uuid = ANY(${ivDecisions.taggedEntityIds})`),
      )
      .orderBy(desc(ivDecisions.decidedAt))
      .limit(20),
    db
      .select({
        session: ivSessions,
        hostDisplayName: profiles.displayName,
        hostSlug: profiles.slug,
      })
      .from(ivSessions)
      .leftJoin(profiles, eq(profiles.id, ivSessions.hostId))
      .where(and(eq(ivSessions.programId, viewer.programId), sql`${row.id}::uuid = ANY(${ivSessions.taggedEntityIds})`))
      .orderBy(desc(ivSessions.startsAt))
      .limit(20),
    computeEntityFinancials(viewer.programId),
  ]);

  const callerMember = viewer.userId ? memberRows.find((m) => m.id === viewer.userId) : undefined;

  const otherIds = Array.from(
    new Set(relationRows.map((r) => (r.sourceEntityId === row.id ? r.targetEntityId : r.sourceEntityId))),
  );

  const otherMap = new Map<
    string,
    {
      id: string;
      entityType: IVEntityType;
      slug: string;
      title: string;
      stage: IVEntityStage;
      visibility: string;
      createdBy: string | null;
    }
  >();

  if (otherIds.length > 0) {
    const others = await db
      .select()
      .from(ivEntities)
      .where(and(inArray(ivEntities.id, otherIds), isNull(ivEntities.archivedAt)));
    for (const o of others) {
      if (
        canViewEntity({
          visibility: o.visibility,
          entityId: o.id,
          createdBy: o.createdBy,
          viewer,
          memberEntityIds,
        })
      ) {
        otherMap.set(o.id, {
          id: o.id,
          entityType: o.entityType as IVEntityType,
          slug: o.slug,
          title: o.title,
          stage: o.stage as IVEntityStage,
          visibility: o.visibility,
          createdBy: o.createdBy,
        });
      }
    }
  }

  const relations = relationRows.flatMap((rel) => {
    const direction = rel.sourceEntityId === row.id ? ("outgoing" as const) : ("incoming" as const);
    const otherId = direction === "outgoing" ? rel.targetEntityId : rel.sourceEntityId;
    const other = otherMap.get(otherId);
    if (!other) return [];
    return [
      {
        id: rel.id,
        direction,
        relationType: rel.relationType as IVEntityDetail["relations"][number]["relationType"],
        status: rel.status as IVEntityDetail["relations"][number]["status"],
        amount: rel.amount,
        notes: rel.notes,
        otherEntity: {
          id: other.id,
          entityType: other.entityType,
          slug: other.slug,
          title: other.title,
          stage: other.stage,
        },
      },
    ];
  });

  const visibleDecisions = decisionRows.filter(({ decision }) =>
    canViewDocument({
      visibility: decision.visibility,
      allowedEntityIds: [],
      uploadedBy: decision.createdBy,
      viewer,
      memberEntityIds,
    }),
  );

  const visibleSessions = sessionRows.filter(({ session }) =>
    canViewDocument({
      visibility: session.visibility,
      allowedEntityIds: [],
      uploadedBy: session.hostId,
      viewer,
      memberEntityIds,
    }),
  );

  const ventureFin = financials.ventures.get(row.id);

  return {
    entity: {
      id: row.id,
      entityType: row.entityType as IVEntityType,
      slug: row.slug,
      title: row.title,
      subtitleOrThesis: row.subtitleOrThesis,
      bodyMarkdown: row.bodyMarkdown,
      coverImageUrl: row.coverImageUrl,
      themeColor: row.themeColor,
      stage: row.stage as IVEntityStage,
      affiliation: row.affiliation as IVAffiliation,
      visibility: row.visibility as IVEntityDetail["visibility"],
      metadata: row.metadata ?? {},
      ...(row.entityType === "fund"
        ? { financials: financials.funds.get(row.id) }
        : {
            approvedFunding: ventureFin?.approvedFunding ?? 0,
            disbursedFunding: ventureFin?.disbursedFunding ?? 0,
          }),
      widgets: row.widgets ?? [],
      memberCount: memberRows.length,
      members: memberRows.map((m) => ({
        id: m.id,
        displayName: m.displayName,
        slug: m.slug,
        role: m.role as IVEntityDetail["members"][number]["role"],
        joinedAt: m.joinedAt.toISOString(),
      })),
      relations,
      decisions: visibleDecisions.map(({ decision, authorDisplayName, authorSlug }) => ({
        id: decision.id,
        summary: decision.summary,
        rationale: decision.rationale,
        decidedAt: decision.decidedAt.toISOString(),
        sessionId: decision.sessionId,
        taggedEntityIds: decision.taggedEntityIds,
        visibility: decision.visibility as IVEntityDetail["decisions"][number]["visibility"],
        createdBy: decision.createdBy
          ? { id: decision.createdBy, displayName: authorDisplayName, slug: authorSlug }
          : null,
      })),
      sessions: visibleSessions.map(({ session, hostDisplayName, hostSlug }) => ({
        id: session.id,
        externalEventId: session.externalEventId,
        title: session.title,
        description: session.description,
        startsAt: session.startsAt.toISOString(),
        endsAt: session.endsAt ? session.endsAt.toISOString() : null,
        locationOrUrl: session.locationOrUrl,
        visibility: session.visibility as IVEntityDetail["sessions"][number]["visibility"],
        miroBoardUrl: session.miroBoardUrl,
        sharedNotesUrl: session.sharedNotesUrl,
        minutesMarkdown: session.minutesMarkdown,
        recordingUrl: session.recordingUrl,
        host: session.hostId ? { id: session.hostId, displayName: hostDisplayName, slug: hostSlug } : null,
        taggedEntityIds: session.taggedEntityIds,
      })),
      canEdit: canEditEntity({
        role: callerMember?.role ?? null,
        createdBy: row.createdBy,
        viewer,
      }),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    },
  };
}

export type UpdateIVEntityInput = {
  title?: string;
  subtitleOrThesis?: string | null;
  bodyMarkdown?: string;
  stage?: IVEntityStage;
  affiliation?: IVAffiliation;
  visibility?: IVVisibility;
  themeColor?: string | null;
  widgets?: IVWidgetInstance[];
  metadata?: IVEntityMetadata;
};

async function loadEntityWithEditCheck(
  viewer: ResolvedIVViewer,
  slug: string,
): Promise<{ ok: true; row: typeof ivEntities.$inferSelect } | { ok: false; error: "not_found" | "forbidden" }> {
  if (!viewer.programId) return { ok: false, error: "not_found" };
  const [row] = await db
    .select()
    .from(ivEntities)
    .where(and(eq(ivEntities.programId, viewer.programId), eq(ivEntities.slug, slug), isNull(ivEntities.archivedAt)));
  if (!row) return { ok: false, error: "not_found" };

  let role: string | null = null;
  if (viewer.userId) {
    const [member] = await db
      .select({ role: ivEntityMembers.role })
      .from(ivEntityMembers)
      .where(and(eq(ivEntityMembers.entityId, row.id), eq(ivEntityMembers.profileId, viewer.userId)));
    role = member?.role ?? null;
  }

  if (!canEditEntity({ role, createdBy: row.createdBy, viewer })) {
    const memberSet = await listUserEntityMemberships(viewer.userId);
    if (
      !canViewEntity({
        visibility: row.visibility,
        entityId: row.id,
        createdBy: row.createdBy,
        viewer,
        memberEntityIds: memberSet,
      })
    ) {
      return { ok: false, error: "not_found" };
    }
    return { ok: false, error: "forbidden" };
  }

  return { ok: true, row };
}

export async function updateIVEntityBySlug(
  viewer: ResolvedIVViewer,
  slug: string,
  input: UpdateIVEntityInput,
): Promise<{ entity: IVEntityDetail } | { error: "not_found" | "forbidden" | "invalid_input" }> {
  const check = await loadEntityWithEditCheck(viewer, slug);
  if (!check.ok) return { error: check.error };
  const { row } = check;

  const updates: Partial<typeof ivEntities.$inferInsert> = {};
  if (input.title !== undefined) {
    const t = input.title.trim();
    if (!t || t.length > 140) return { error: "invalid_input" };
    updates.title = t;
  }
  if (input.subtitleOrThesis !== undefined) {
    updates.subtitleOrThesis = input.subtitleOrThesis ? input.subtitleOrThesis.trim() : null;
  }
  if (input.bodyMarkdown !== undefined) updates.bodyMarkdown = input.bodyMarkdown;
  if (input.stage !== undefined) {
    if (!isOneOf(IV_ENTITY_STAGES, input.stage)) return { error: "invalid_input" };
    updates.stage = input.stage;
  }
  if (input.affiliation !== undefined) {
    if (!isOneOf(IV_AFFILIATIONS, input.affiliation)) return { error: "invalid_input" };
    updates.affiliation = input.affiliation;
  }
  if (input.visibility !== undefined) {
    if (!isOneOf(IV_VISIBILITIES, input.visibility)) return { error: "invalid_input" };
    updates.visibility = input.visibility;
  }
  if (input.themeColor !== undefined) updates.themeColor = input.themeColor;
  if (input.widgets !== undefined) updates.widgets = input.widgets;
  if (input.metadata !== undefined) updates.metadata = { ...(row.metadata ?? {}), ...input.metadata };

  const bodyChanged = input.bodyMarkdown !== undefined && input.bodyMarkdown !== row.bodyMarkdown;
  const widgetsChanged = input.widgets !== undefined;

  if (Object.keys(updates).length > 0) {
    await db.update(ivEntities).set(updates).where(eq(ivEntities.id, row.id));
    if (bodyChanged || widgetsChanged) {
      await db.insert(ivEntityVersions).values({
        entityId: row.id,
        editedBy: viewer.userId,
        bodyMarkdown: input.bodyMarkdown ?? row.bodyMarkdown,
        widgets: input.widgets ?? row.widgets ?? [],
      });
    }
  }

  return getIVEntityBySlug(viewer, slug);
}

export async function listIVEntityVersions(
  viewer: ResolvedIVViewer,
  slug: string,
): Promise<{ versions: IVEntityVersionSummary[] } | { error: "not_found" }> {
  if (!viewer.programId) return { error: "not_found" };
  const [row] = await db
    .select()
    .from(ivEntities)
    .where(and(eq(ivEntities.programId, viewer.programId), eq(ivEntities.slug, slug), isNull(ivEntities.archivedAt)));
  if (!row) return { error: "not_found" };

  const memberEntityIds = await listUserEntityMemberships(viewer.userId);
  if (
    !canViewEntity({
      visibility: row.visibility,
      entityId: row.id,
      createdBy: row.createdBy,
      viewer,
      memberEntityIds,
    })
  ) {
    return { error: "not_found" };
  }

  const versions = await db
    .select({
      v: ivEntityVersions,
      editorDisplayName: profiles.displayName,
      editorSlug: profiles.slug,
    })
    .from(ivEntityVersions)
    .leftJoin(profiles, eq(profiles.id, ivEntityVersions.editedBy))
    .where(eq(ivEntityVersions.entityId, row.id))
    .orderBy(desc(ivEntityVersions.createdAt))
    .limit(30);

  return {
    versions: versions.map(({ v, editorDisplayName, editorSlug }) => ({
      id: v.id,
      bodyMarkdown: v.bodyMarkdown,
      widgets: v.widgets ?? [],
      createdAt: v.createdAt.toISOString(),
      editedBy: v.editedBy ? { id: v.editedBy, displayName: editorDisplayName, slug: editorSlug } : null,
    })),
  };
}

export async function restoreIVEntityVersion(
  viewer: ResolvedIVViewer,
  slug: string,
  versionId: string,
): Promise<{ entity: IVEntityDetail } | { error: "not_found" | "forbidden" }> {
  const check = await loadEntityWithEditCheck(viewer, slug);
  if (!check.ok) return { error: check.error };
  const { row } = check;

  const [version] = await db
    .select()
    .from(ivEntityVersions)
    .where(and(eq(ivEntityVersions.id, versionId), eq(ivEntityVersions.entityId, row.id)));
  if (!version) return { error: "not_found" };

  await db
    .update(ivEntities)
    .set({
      bodyMarkdown: version.bodyMarkdown,
      widgets: version.widgets ?? [],
    })
    .where(eq(ivEntities.id, row.id));

  await db.insert(ivEntityVersions).values({
    entityId: row.id,
    editedBy: viewer.userId,
    bodyMarkdown: version.bodyMarkdown,
    widgets: version.widgets ?? [],
  });

  return getIVEntityBySlug(viewer, slug);
}

export async function upsertIVEntityMember(
  viewer: ResolvedIVViewer,
  slug: string,
  input: { profileId: string; role: IVMemberRole },
): Promise<{ ok: true } | { error: "not_found" | "forbidden" | "invalid_input" }> {
  if (!isOneOf(IV_MEMBER_ROLES, input.role)) return { error: "invalid_input" };
  const check = await loadEntityWithEditCheck(viewer, slug);
  if (!check.ok) return { error: check.error };

  const [targetProfile] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, input.profileId));
  if (!targetProfile) return { error: "not_found" };

  await db
    .insert(ivEntityMembers)
    .values({
      entityId: check.row.id,
      profileId: input.profileId,
      role: input.role,
    })
    .onConflictDoUpdate({
      target: [ivEntityMembers.entityId, ivEntityMembers.profileId],
      set: { role: input.role },
    });

  return { ok: true };
}

export async function removeIVEntityMember(
  viewer: ResolvedIVViewer,
  slug: string,
  profileId: string,
): Promise<{ ok: true } | { error: "not_found" | "forbidden" | "last_owner" }> {
  const check = await loadEntityWithEditCheck(viewer, slug);
  if (!check.ok) return { error: check.error };

  const currentMembers = await db
    .select({ profileId: ivEntityMembers.profileId, role: ivEntityMembers.role })
    .from(ivEntityMembers)
    .where(eq(ivEntityMembers.entityId, check.row.id));

  const target = currentMembers.find((m) => m.profileId === profileId);
  if (!target) return { error: "not_found" };

  const owners = currentMembers.filter((m) => m.role === "owner");
  if (target.role === "owner" && owners.length <= 1) {
    return { error: "last_owner" };
  }

  await db
    .delete(ivEntityMembers)
    .where(and(eq(ivEntityMembers.entityId, check.row.id), eq(ivEntityMembers.profileId, profileId)));
  return { ok: true };
}

export async function createIVEntityRelation(
  viewer: ResolvedIVViewer,
  sourceSlug: string,
  input: {
    targetEntityId: string;
    relationType: IVRelationType;
    amount?: string | null;
    status?: IVRelationStatus;
    notes?: string | null;
  },
): Promise<{ id: string } | { error: "not_found" | "forbidden" | "invalid_input" }> {
  if (!viewer.programId) return { error: "not_found" };
  if (!viewer.isParticipant && !viewer.isIVAdmin) return { error: "forbidden" };
  if (!isOneOf(IV_RELATION_TYPES, input.relationType)) return { error: "invalid_input" };

  const [source] = await db
    .select()
    .from(ivEntities)
    .where(
      and(eq(ivEntities.programId, viewer.programId), eq(ivEntities.slug, sourceSlug), isNull(ivEntities.archivedAt)),
    );
  const [target] = await db
    .select()
    .from(ivEntities)
    .where(
      and(
        eq(ivEntities.programId, viewer.programId),
        eq(ivEntities.id, input.targetEntityId),
        isNull(ivEntities.archivedAt),
      ),
    );
  if (!source || !target) return { error: "not_found" };
  if (source.id === target.id) return { error: "invalid_input" };

  let sourceRole: string | null = null;
  let targetRole: string | null = null;
  if (viewer.userId) {
    const memberships = await db
      .select({ entityId: ivEntityMembers.entityId, role: ivEntityMembers.role })
      .from(ivEntityMembers)
      .where(
        and(eq(ivEntityMembers.profileId, viewer.userId), inArray(ivEntityMembers.entityId, [source.id, target.id])),
      );
    sourceRole = memberships.find((m) => m.entityId === source.id)?.role ?? null;
    targetRole = memberships.find((m) => m.entityId === target.id)?.role ?? null;
  }

  const canEditSource = canEditEntity({ role: sourceRole, createdBy: source.createdBy, viewer });
  const canEditTarget = canEditEntity({ role: targetRole, createdBy: target.createdBy, viewer });

  if (input.relationType === "funded_by") {
    if (!canEditTarget) return { error: "forbidden" };
  } else if (!canEditSource && !canEditTarget) {
    return { error: "forbidden" };
  }

  const desiredStatus: IVRelationStatus =
    input.status && isOneOf(IV_RELATION_STATUSES, input.status)
      ? input.status
      : input.relationType === "funded_by"
        ? "approved"
        : "pending";

  const cleanAmount = input.amount && /^\d+(\.\d{1,2})?$/.test(input.amount.trim()) ? input.amount.trim() : null;

  const [created] = await db
    .insert(ivEntityRelations)
    .values({
      sourceEntityId: source.id,
      targetEntityId: target.id,
      relationType: input.relationType,
      amount: cleanAmount,
      status: desiredStatus,
      notes: input.notes?.trim() || null,
    })
    .returning({ id: ivEntityRelations.id });

  return { id: created.id };
}

export async function updateIVEntityRelation(
  viewer: ResolvedIVViewer,
  entitySlug: string,
  relationId: string,
  input: {
    relationType?: IVRelationType;
    status?: IVRelationStatus;
    amount?: string | null;
    notes?: string | null;
  },
): Promise<{ ok: true } | { error: "not_found" | "forbidden" | "invalid_input" }> {
  if (!viewer.programId) return { error: "not_found" };
  const [entity] = await db
    .select()
    .from(ivEntities)
    .where(
      and(eq(ivEntities.programId, viewer.programId), eq(ivEntities.slug, entitySlug), isNull(ivEntities.archivedAt)),
    );
  if (!entity) return { error: "not_found" };

  const [rel] = await db
    .select()
    .from(ivEntityRelations)
    .where(
      and(
        eq(ivEntityRelations.id, relationId),
        or(eq(ivEntityRelations.sourceEntityId, entity.id), eq(ivEntityRelations.targetEntityId, entity.id)),
      ),
    );
  if (!rel) return { error: "not_found" };

  const [target] = await db.select().from(ivEntities).where(eq(ivEntities.id, rel.targetEntityId));
  if (!target) return { error: "not_found" };

  let targetRole: string | null = null;
  if (viewer.userId) {
    const [m] = await db
      .select({ role: ivEntityMembers.role })
      .from(ivEntityMembers)
      .where(and(eq(ivEntityMembers.entityId, target.id), eq(ivEntityMembers.profileId, viewer.userId)));
    targetRole = m?.role ?? null;
  }

  if (!canEditEntity({ role: targetRole, createdBy: target.createdBy, viewer })) {
    return { error: "forbidden" };
  }

  const updates: Partial<typeof ivEntityRelations.$inferInsert> = {};
  if (input.relationType !== undefined) {
    if (!isOneOf(IV_RELATION_TYPES, input.relationType)) return { error: "invalid_input" };
    updates.relationType = input.relationType;
  }
  if (input.status !== undefined) {
    if (!isOneOf(IV_RELATION_STATUSES, input.status)) return { error: "invalid_input" };
    updates.status = input.status;
  }
  if (input.amount !== undefined) {
    updates.amount = input.amount && /^\d+(\.\d{1,2})?$/.test(input.amount.trim()) ? input.amount.trim() : null;
  }
  if (input.notes !== undefined) {
    updates.notes = input.notes ? input.notes.trim() : null;
  }

  if (Object.keys(updates).length > 0) {
    await db.update(ivEntityRelations).set(updates).where(eq(ivEntityRelations.id, rel.id));
  }

  return { ok: true };
}
