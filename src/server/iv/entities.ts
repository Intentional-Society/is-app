import { and, count, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";

import { isOneOf } from "@/lib/guards";
import {
  IV_AFFILIATIONS,
  IV_ENTITY_STAGES,
  IV_MEMBER_ROLES,
  IV_RELATION_STATUSES,
  IV_RELATION_TYPES,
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
import { events, profiles } from "../schema";
import {
  canEditEntity,
  canSeeIV,
  ivAccessOf,
  ivVisibleTo,
  ivVisibleToFromInput,
  type ResolvedIVViewer,
} from "./access";
import { computeEntityFinancials } from "./balances";
import { mapIVEvent, selectIVEvents, visibleIVEvents } from "./meetings";
import { ivDecisions, ivEntities, ivEntityMembers, ivEntityRelations, ivEntityVersions, ivEvents } from "./schema";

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
  // An authoring preset ({ audience, entityIds }); defaults to the program.
  access?: unknown;
  themeColor?: string | null;
  widgets?: IVWidgetInstance[];
  metadata?: IVEntityMetadata;
  coHostIds?: string[];
};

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
  const id = crypto.randomUUID();
  const visibleTo = await ivVisibleToFromInput(viewer, input.access ?? { audience: "program" }, { selfEntityId: id });
  if (!visibleTo) return { error: "invalid_input" };
  const bodyMarkdown = input.bodyMarkdown ?? "";

  const [created] = await db
    .insert(ivEntities)
    .values({
      id,
      programId: viewer.programId,
      entityType: input.entityType,
      slug,
      title,
      subtitleOrThesis: input.subtitleOrThesis?.trim() || null,
      bodyMarkdown,
      themeColor: input.themeColor?.trim() || null,
      stage,
      affiliation,
      visibleTo,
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
      access: ivAccessOf(viewer, created.visibleTo),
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

  conditions.push(ivVisibleTo(viewer, ivEntities));

  const visible = await db
    .select()
    .from(ivEntities)
    .where(and(...conditions))
    .orderBy(desc(ivEntities.updatedAt));

  if (visible.length === 0) return [];

  const [countRows, financials] = await Promise.all([
    db
      .select({ entityId: ivEntityMembers.entityId, total: count() })
      .from(ivEntityMembers)
      .where(
        and(
          inArray(
            ivEntityMembers.entityId,
            visible.map((r) => r.id),
          ),
          isNotNull(ivEntityMembers.profileId),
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
      access: ivAccessOf(viewer, e.visibleTo),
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

  if (!row || !canSeeIV(viewer, row)) return { error: "not_found" };

  const [memberRows, relationRows, decisionRows, eventRows, financials] = await Promise.all([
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
        and(
          eq(ivDecisions.programId, viewer.programId),
          sql`${row.id}::uuid = ANY(${ivDecisions.taggedEntityIds})`,
          ivVisibleTo(viewer, ivDecisions),
        ),
      )
      .orderBy(desc(ivDecisions.decidedAt))
      .limit(20),
    selectIVEvents()
      .where(and(visibleIVEvents(viewer, viewer.programId), sql`${row.id}::uuid = ANY(${ivEvents.taggedEntityIds})`))
      .orderBy(desc(events.startsAt))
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
    }
  >();

  if (otherIds.length > 0) {
    const others = await db
      .select()
      .from(ivEntities)
      .where(and(inArray(ivEntities.id, otherIds), isNull(ivEntities.archivedAt), ivVisibleTo(viewer, ivEntities)));
    for (const o of others) {
      otherMap.set(o.id, {
        id: o.id,
        entityType: o.entityType as IVEntityType,
        slug: o.slug,
        title: o.title,
        stage: o.stage as IVEntityStage,
      });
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
      access: ivAccessOf(viewer, row.visibleTo),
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
      decisions: decisionRows.map(({ decision, authorDisplayName, authorSlug }) => ({
        id: decision.id,
        summary: decision.summary,
        rationale: decision.rationale,
        decidedAt: decision.decidedAt.toISOString(),
        eventId: decision.eventId,
        taggedEntityIds: decision.taggedEntityIds,
        access: ivAccessOf(viewer, decision.visibleTo),
        createdBy: decision.createdBy
          ? { id: decision.createdBy, displayName: authorDisplayName, slug: authorSlug }
          : null,
      })),
      events: eventRows.map(mapIVEvent),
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
  access?: unknown;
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
    return { ok: false, error: canSeeIV(viewer, row) ? "forbidden" : "not_found" };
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
  if (input.access !== undefined) {
    const visibleTo = await ivVisibleToFromInput(viewer, input.access, { selfEntityId: row.id });
    if (!visibleTo) return { error: "invalid_input" };
    updates.visibleTo = visibleTo;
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
  if (!row || !canSeeIV(viewer, row)) return { error: "not_found" };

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

// Whether the space would be left without an owner if this person stopped being one.
async function isLastOwner(entityId: string, profileId: string): Promise<boolean> {
  const owners = await db
    .select({ profileId: ivEntityMembers.profileId })
    .from(ivEntityMembers)
    .where(and(eq(ivEntityMembers.entityId, entityId), eq(ivEntityMembers.role, "owner")));
  return owners.length === 1 && owners[0].profileId === profileId;
}

export async function upsertIVEntityMember(
  viewer: ResolvedIVViewer,
  slug: string,
  input: { profileId: string; role: IVMemberRole },
): Promise<{ ok: true } | { error: "not_found" | "forbidden" | "invalid_input" | "last_owner" }> {
  if (!isOneOf(IV_MEMBER_ROLES, input.role)) return { error: "invalid_input" };
  const check = await loadEntityWithEditCheck(viewer, slug);
  if (!check.ok) return { error: check.error };

  const [targetProfile] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, input.profileId));
  if (!targetProfile) return { error: "not_found" };
  if (input.role !== "owner" && (await isLastOwner(check.row.id, input.profileId))) return { error: "last_owner" };

  await db
    .insert(ivEntityMembers)
    .values({
      entityId: check.row.id,
      profileId: input.profileId,
      role: input.role,
    })
    .onConflictDoUpdate({
      target: [ivEntityMembers.profileId, ivEntityMembers.entityId],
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

  if (await isLastOwner(check.row.id, profileId)) return { error: "last_owner" };

  const removed = await db
    .delete(ivEntityMembers)
    .where(and(eq(ivEntityMembers.entityId, check.row.id), eq(ivEntityMembers.profileId, profileId)))
    .returning({ id: ivEntityMembers.id });
  return removed.length > 0 ? { ok: true } : { error: "not_found" };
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
