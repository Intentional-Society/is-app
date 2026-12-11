import { and, eq, inArray, isNull, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import type { IVActivityItem, IVActivityPage, IVActivitySource, IVPersonRef } from "@/lib/iv/types";

import { db } from "../db";
import { comments, profilePrograms, profiles } from "../schema";
import { canViewDocument, canViewEntity, listUserEntityMemberships, type ResolvedIVViewer } from "./access";
import { COMMENTABLE_TYPE, targetTypeOf } from "./comments";
import { canViewMeetingRecord } from "./meetings";
import {
  ivDecisions,
  ivDocuments,
  ivEntities,
  ivEntityMembers,
  ivEntityVersions,
  ivSessions,
  ivTransactions,
} from "./schema";

// The IV activity feed (docs/design-iv-activity-feed.md): one item per
// individual action, read from the tables that already record it — no events
// table, no writes. Each source shows an item only when the viewer could see
// the thing it points at elsewhere in IV, using the same helpers those pages use.
//
// Paging is newest first by (time, item id). Times compare at millisecond
// precision in SQL and in the cursor, so a row is never skipped or repeated
// across pages even when several share a timestamp (seed data does).

export const ACTIVITY_PAGE_MAX = 50;
const CHUNK = 50;
const MAX_ROUNDS = 20;

type Cursor = { at: string; id: string }; // at: ISO 8601 UTC, millisecond precision

export function encodeActivityCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

export function decodeActivityCursor(raw: string): Cursor | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object") return null;
    const { at, id } = parsed as Record<string, unknown>;
    if (typeof at !== "string" || typeof id !== "string" || Number.isNaN(Date.parse(at))) return null;
    return { at: new Date(at).toISOString(), id };
  } catch {
    return null;
  }
}

// Where a source resumes: rows older than `at`; at exactly `at`, rows whose key
// sorts below `key` ("all" = every row at `at`, null = none at `at`).
type Bound = { at: string; key: string | "all" | null } | null;

function boundForSource(source: IVActivitySource, cursor: Cursor | null): Bound {
  if (!cursor) return null;
  const prefix = `${source}:`;
  const head = cursor.id.slice(0, prefix.length);
  if (head === prefix) return { at: cursor.at, key: cursor.id.slice(prefix.length) };
  return { at: cursor.at, key: prefix < head ? "all" : null };
}

const msTime = (col: AnyPgColumn) => sql`date_trunc('milliseconds', ${col})`;
const msIso = (col: AnyPgColumn) =>
  sql<string>`to_char(date_trunc('milliseconds', ${col}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

function olderThan(col: AnyPgColumn, key: SQL, bound: Bound): SQL {
  if (!bound) return sql`true`;
  const at = sql`${bound.at}::timestamptz`;
  if (bound.key === "all") return sql`${msTime(col)} <= ${at}`;
  if (bound.key === null) return sql`${msTime(col)} < ${at}`;
  return sql`(${msTime(col)} < ${at} OR (${msTime(col)} = ${at} AND ${key} COLLATE "C" < ${bound.key}))`;
}

const newestFirst = (col: AnyPgColumn, key: SQL) => [sql`${msTime(col)} DESC`, sql`${key} COLLATE "C" DESC`];

type Ctx = {
  viewer: ResolvedIVViewer;
  programId: string;
  memberEntityIds: Set<string>;
};

type ActorRow = {
  actorId: string | null;
  actorName: string | null;
  actorSlug: string | null;
  actorHidden: boolean | null;
  actorDeactivatedAt: Date | null;
};

const actorColumns = {
  actorId: profiles.id,
  actorName: profiles.displayName,
  actorSlug: profiles.slug,
  actorHidden: profiles.hidden,
  actorDeactivatedAt: profiles.deactivatedAt,
};

// undefined = the item must be dropped (a hidden or deactivated member, for a
// non-admin viewer, as comments already do); null = a deleted account.
function actorFor(row: ActorRow, ctx: Ctx): IVPersonRef | null | undefined {
  if (!row.actorId) return null;
  if (!ctx.viewer.isIVAdmin && (row.actorHidden || row.actorDeactivatedAt !== null)) return undefined;
  return { id: row.actorId, displayName: row.actorName, slug: row.actorSlug };
}

type Scanned = { at: string; key: string; item: IVActivityItem | null };

type SourceDef = (ctx: Ctx, bound: Bound, limit: number) => Promise<Scanned[]>;

const ENTITY_NOUNS: Record<string, string> = { fund: "fund", venture: "venture", org: "organization" };
const entityNoun = (type: string) => ENTITY_NOUNS[type] ?? "space";
const entityHref = (type: string, slug: string) => (type === "fund" ? `/iv/funds/${slug}` : `/iv/ventures/${slug}`);

const ROLE_DETAILS: Record<string, string> = {
  owner: "as owner",
  co_host: "as co-host",
  contributor: "as contributor",
};

const TRANSACTION_LABELS: Record<string, string> = {
  inflow_donation: "donation",
  conceptual_allocation: "allocation",
  disbursement: "disbursement",
  return_unspent: "return of unspent funds",
  physical_transfer: "bank transfer",
};

function formatAmount(amount: string, currency: string): string {
  const value = Number(amount);
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
  } catch {
    return `${value.toLocaleString("en-US")} ${currency}`;
  }
}

function truncate(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

function item(
  source: IVActivitySource,
  key: string,
  at: string,
  rest: Omit<IVActivityItem, "id" | "source" | "occurredAt">,
) {
  return { id: `${source}:${key}`, source, occurredAt: at, ...rest } satisfies IVActivityItem;
}

const memberJoined: SourceDef = async (ctx, bound, limit) => {
  const key = sql<string>`${profilePrograms.profileId}::text`;
  const rows = await db
    .select({ at: msIso(profilePrograms.assignedAt), key, ...actorColumns })
    .from(profilePrograms)
    .innerJoin(profiles, eq(profiles.id, profilePrograms.profileId))
    .where(
      and(
        eq(profilePrograms.programId, ctx.programId),
        isNull(profilePrograms.leftAt),
        olderThan(profilePrograms.assignedAt, key, bound),
      ),
    )
    .orderBy(...newestFirst(profilePrograms.assignedAt, key))
    .limit(limit);
  return rows.map((r) => {
    const actor = actorFor(r, ctx);
    return {
      at: r.at,
      key: r.key,
      item:
        actor === undefined
          ? null
          : item("member_joined", r.key, r.at, { actor, verb: "joined Intentional Ventures", target: null }),
    };
  });
};

const entityCreated: SourceDef = async (ctx, bound, limit) => {
  const key = sql<string>`${ivEntities.id}::text`;
  const rows = await db
    .select({
      at: msIso(ivEntities.createdAt),
      key,
      entityId: ivEntities.id,
      entityType: ivEntities.entityType,
      slug: ivEntities.slug,
      title: ivEntities.title,
      visibility: ivEntities.visibility,
      createdBy: ivEntities.createdBy,
      ...actorColumns,
    })
    .from(ivEntities)
    .leftJoin(profiles, eq(profiles.id, ivEntities.createdBy))
    .where(
      and(
        eq(ivEntities.programId, ctx.programId),
        isNull(ivEntities.archivedAt),
        olderThan(ivEntities.createdAt, key, bound),
      ),
    )
    .orderBy(...newestFirst(ivEntities.createdAt, key))
    .limit(limit);
  return rows.map((r) => {
    const actor = actorFor(r, ctx);
    const visible =
      actor !== undefined &&
      canViewEntity({
        visibility: r.visibility,
        entityId: r.entityId,
        createdBy: r.createdBy,
        viewer: ctx.viewer,
        memberEntityIds: ctx.memberEntityIds,
      });
    return {
      at: r.at,
      key: r.key,
      item: visible
        ? item("entity_created", r.key, r.at, {
            actor: actor ?? null,
            verb: `created the ${entityNoun(r.entityType)}`,
            target: { label: r.title, href: entityHref(r.entityType, r.slug) },
          })
        : null,
    };
  });
};

const entityJoined: SourceDef = async (ctx, bound, limit) => {
  const key = sql<string>`${ivEntityMembers.entityId}::text || ':' || ${ivEntityMembers.profileId}::text`;
  const rows = await db
    .select({
      at: msIso(ivEntityMembers.joinedAt),
      key,
      role: ivEntityMembers.role,
      entityId: ivEntities.id,
      entityType: ivEntities.entityType,
      slug: ivEntities.slug,
      title: ivEntities.title,
      visibility: ivEntities.visibility,
      createdBy: ivEntities.createdBy,
      ...actorColumns,
    })
    .from(ivEntityMembers)
    .innerJoin(ivEntities, eq(ivEntities.id, ivEntityMembers.entityId))
    .innerJoin(profiles, eq(profiles.id, ivEntityMembers.profileId))
    .where(
      and(
        eq(ivEntities.programId, ctx.programId),
        isNull(ivEntities.archivedAt),
        // The creator's own owner row is part of "created", not a separate join.
        sql`NOT (${ivEntityMembers.role} = 'owner' AND ${ivEntityMembers.profileId} IS NOT DISTINCT FROM ${ivEntities.createdBy})`,
        olderThan(ivEntityMembers.joinedAt, key, bound),
      ),
    )
    .orderBy(...newestFirst(ivEntityMembers.joinedAt, key))
    .limit(limit);
  return rows.map((r) => {
    const actor = actorFor(r, ctx);
    const visible =
      actor !== undefined &&
      canViewEntity({
        visibility: r.visibility,
        entityId: r.entityId,
        createdBy: r.createdBy,
        viewer: ctx.viewer,
        memberEntityIds: ctx.memberEntityIds,
      });
    return {
      at: r.at,
      key: r.key,
      item: visible
        ? item("entity_joined", r.key, r.at, {
            actor: actor ?? null,
            verb: `joined the ${entityNoun(r.entityType)}`,
            target: { label: r.title, href: entityHref(r.entityType, r.slug) },
            ...(ROLE_DETAILS[r.role] ? { detail: ROLE_DETAILS[r.role] } : {}),
          })
        : null,
    };
  });
};

const entityUpdated: SourceDef = async (ctx, bound, limit) => {
  const key = sql<string>`${ivEntityVersions.id}::text`;
  const rows = await db
    .select({
      at: msIso(ivEntityVersions.createdAt),
      key,
      entityId: ivEntities.id,
      entityType: ivEntities.entityType,
      slug: ivEntities.slug,
      title: ivEntities.title,
      visibility: ivEntities.visibility,
      createdBy: ivEntities.createdBy,
      ...actorColumns,
    })
    .from(ivEntityVersions)
    .innerJoin(ivEntities, eq(ivEntities.id, ivEntityVersions.entityId))
    .leftJoin(profiles, eq(profiles.id, ivEntityVersions.editedBy))
    .where(
      and(
        eq(ivEntities.programId, ctx.programId),
        isNull(ivEntities.archivedAt),
        // The first version is written at creation, which "created" already reports.
        sql`EXISTS (SELECT 1 FROM iv_entity_versions earlier WHERE earlier.entity_id = ${ivEntityVersions.entityId} AND (earlier.created_at, earlier.id) < (${ivEntityVersions.createdAt}, ${ivEntityVersions.id}))`,
        olderThan(ivEntityVersions.createdAt, key, bound),
      ),
    )
    .orderBy(...newestFirst(ivEntityVersions.createdAt, key))
    .limit(limit);
  return rows.map((r) => {
    const actor = actorFor(r, ctx);
    const visible =
      actor !== undefined &&
      canViewEntity({
        visibility: r.visibility,
        entityId: r.entityId,
        createdBy: r.createdBy,
        viewer: ctx.viewer,
        memberEntityIds: ctx.memberEntityIds,
      });
    return {
      at: r.at,
      key: r.key,
      item: visible
        ? item("entity_updated", r.key, r.at, {
            actor: actor ?? null,
            verb: `updated the ${entityNoun(r.entityType)} page`,
            target: { label: r.title, href: entityHref(r.entityType, r.slug) },
          })
        : null,
    };
  });
};

// A comment's target, resolved with the same rule comments.ts uses to decide
// who may read that target's comments.
type CommentTarget = { label: string; href: string } | null;

async function loadCommentTargets(
  ctx: Ctx,
  refs: Array<{ targetType: string; targetId: string }>,
): Promise<Map<string, CommentTarget>> {
  const out = new Map<string, CommentTarget>();
  const idsOf = (type: string) => [...new Set(refs.filter((r) => r.targetType === type).map((r) => r.targetId))];
  const { viewer, memberEntityIds, programId } = ctx;

  const entityIds = idsOf("entity");
  if (entityIds.length > 0) {
    const rows = await db
      .select()
      .from(ivEntities)
      .where(
        and(inArray(ivEntities.id, entityIds), eq(ivEntities.programId, programId), isNull(ivEntities.archivedAt)),
      );
    for (const e of rows) {
      const ok = canViewEntity({
        visibility: e.visibility,
        entityId: e.id,
        createdBy: e.createdBy,
        viewer,
        memberEntityIds,
      });
      out.set(`entity:${e.id}`, ok ? { label: e.title, href: entityHref(e.entityType, e.slug) } : null);
    }
  }

  const sessionIds = idsOf("session");
  if (sessionIds.length > 0) {
    const rows = await db
      .select()
      .from(ivSessions)
      .where(and(inArray(ivSessions.id, sessionIds), eq(ivSessions.programId, programId)));
    for (const s of rows) {
      const ok = canViewDocument({
        visibility: s.visibility,
        allowedEntityIds: [],
        uploadedBy: s.hostId,
        viewer,
        memberEntityIds,
      });
      out.set(`session:${s.id}`, ok ? { label: s.title, href: "/iv/meetings" } : null);
    }
  }

  const documentIds = idsOf("document");
  if (documentIds.length > 0) {
    const rows = await db
      .select()
      .from(ivDocuments)
      .where(and(inArray(ivDocuments.id, documentIds), eq(ivDocuments.programId, programId)));
    for (const d of rows) {
      const ok = canViewDocument({
        visibility: d.visibility,
        allowedEntityIds: d.allowedEntityIds,
        uploadedBy: d.uploadedBy,
        viewer,
        memberEntityIds,
      });
      out.set(`document:${d.id}`, ok ? { label: d.title, href: `/iv/commons/${d.slug}` } : null);
    }
  }

  const decisionIds = idsOf("decision");
  if (decisionIds.length > 0) {
    const rows = await db
      .select()
      .from(ivDecisions)
      .where(and(inArray(ivDecisions.id, decisionIds), eq(ivDecisions.programId, programId)));
    for (const d of rows) {
      const ok = canViewDocument({
        visibility: d.visibility,
        allowedEntityIds: [],
        uploadedBy: d.createdBy,
        viewer,
        memberEntityIds,
      });
      out.set(
        `decision:${d.id}`,
        ok ? { label: `the decision "${truncate(d.summary, 80)}"`, href: "/iv/meetings" } : null,
      );
    }
  }

  return out;
}

// IV comments live in the shared `comments` table, tagged by the target's table
// name. The table has no program column: a comment whose target isn't in this
// program's IV is dropped when its target is looked up.
const commentPosted: SourceDef = async (ctx, bound, limit) => {
  const key = sql<string>`${comments.id}::text`;
  const scanned = await db
    .select({
      at: msIso(comments.createdAt),
      key,
      commentableType: comments.commentableType,
      targetId: comments.commentableId,
      body: comments.body,
      ...actorColumns,
    })
    .from(comments)
    .leftJoin(profiles, eq(profiles.id, comments.authorId))
    .where(
      and(
        inArray(comments.commentableType, Object.values(COMMENTABLE_TYPE)),
        olderThan(comments.createdAt, key, bound),
      ),
    )
    .orderBy(...newestFirst(comments.createdAt, key))
    .limit(limit);
  const rows = scanned.map((r) => ({ ...r, targetType: targetTypeOf(r.commentableType) ?? "" }));
  const targets = await loadCommentTargets(ctx, rows);
  return rows.map((r) => {
    const actor = actorFor(r, ctx);
    const target = targets.get(`${r.targetType}:${r.targetId}`) ?? null;
    return {
      at: r.at,
      key: r.key,
      item:
        actor !== undefined && target
          ? item("comment_posted", r.key, r.at, {
              actor,
              verb: "commented on",
              target,
              detail: `“${truncate(r.body, 100)}”`,
            })
          : null,
    };
  });
};

const documentAdded: SourceDef = async (ctx, bound, limit) => {
  const key = sql<string>`${ivDocuments.id}::text`;
  const rows = await db
    .select({
      at: msIso(ivDocuments.createdAt),
      key,
      slug: ivDocuments.slug,
      title: ivDocuments.title,
      visibility: ivDocuments.visibility,
      allowedEntityIds: ivDocuments.allowedEntityIds,
      uploadedBy: ivDocuments.uploadedBy,
      ...actorColumns,
    })
    .from(ivDocuments)
    .leftJoin(profiles, eq(profiles.id, ivDocuments.uploadedBy))
    .where(and(eq(ivDocuments.programId, ctx.programId), olderThan(ivDocuments.createdAt, key, bound)))
    .orderBy(...newestFirst(ivDocuments.createdAt, key))
    .limit(limit);
  return rows.map((r) => {
    const actor = actorFor(r, ctx);
    const visible =
      actor !== undefined &&
      canViewDocument({
        visibility: r.visibility,
        allowedEntityIds: r.allowedEntityIds,
        uploadedBy: r.uploadedBy,
        viewer: ctx.viewer,
        memberEntityIds: ctx.memberEntityIds,
      });
    return {
      at: r.at,
      key: r.key,
      item: visible
        ? item("document_added", r.key, r.at, {
            actor: actor ?? null,
            verb: "added",
            target: { label: r.title, href: `/iv/commons/${r.slug}` },
            detail: "to the Learning Commons",
          })
        : null,
    };
  });
};

const sessionScheduled: SourceDef = async (ctx, bound, limit) => {
  const key = sql<string>`${ivSessions.id}::text`;
  const rows = await db
    .select({
      at: msIso(ivSessions.createdAt),
      key,
      title: ivSessions.title,
      startsAt: ivSessions.startsAt,
      visibility: ivSessions.visibility,
      taggedEntityIds: ivSessions.taggedEntityIds,
      hostId: ivSessions.hostId,
      ...actorColumns,
    })
    .from(ivSessions)
    .leftJoin(profiles, eq(profiles.id, ivSessions.hostId))
    .where(and(eq(ivSessions.programId, ctx.programId), olderThan(ivSessions.createdAt, key, bound)))
    .orderBy(...newestFirst(ivSessions.createdAt, key))
    .limit(limit);
  return rows.map((r) => {
    const actor = actorFor(r, ctx);
    const visible =
      actor !== undefined &&
      canViewMeetingRecord({
        visibility: r.visibility,
        taggedEntityIds: r.taggedEntityIds,
        authorId: r.hostId,
        viewer: ctx.viewer,
        memberEntityIds: ctx.memberEntityIds,
      });
    return {
      at: r.at,
      key: r.key,
      item: visible
        ? item("session_scheduled", r.key, r.at, {
            actor: actor ?? null,
            verb: "scheduled",
            target: { label: r.title, href: "/iv/meetings" },
            detail: "for",
            detailAt: r.startsAt.toISOString(),
          })
        : null,
    };
  });
};

const decisionRecorded: SourceDef = async (ctx, bound, limit) => {
  const key = sql<string>`${ivDecisions.id}::text`;
  const rows = await db
    .select({
      at: msIso(ivDecisions.decidedAt),
      key,
      summary: ivDecisions.summary,
      visibility: ivDecisions.visibility,
      taggedEntityIds: ivDecisions.taggedEntityIds,
      createdBy: ivDecisions.createdBy,
      ...actorColumns,
    })
    .from(ivDecisions)
    .leftJoin(profiles, eq(profiles.id, ivDecisions.createdBy))
    .where(and(eq(ivDecisions.programId, ctx.programId), olderThan(ivDecisions.decidedAt, key, bound)))
    .orderBy(...newestFirst(ivDecisions.decidedAt, key))
    .limit(limit);
  return rows.map((r) => {
    const actor = actorFor(r, ctx);
    const visible =
      actor !== undefined &&
      canViewMeetingRecord({
        visibility: r.visibility,
        taggedEntityIds: r.taggedEntityIds,
        authorId: r.createdBy,
        viewer: ctx.viewer,
        memberEntityIds: ctx.memberEntityIds,
      });
    return {
      at: r.at,
      key: r.key,
      item: visible
        ? item("decision_recorded", r.key, r.at, {
            actor: actor ?? null,
            verb: "recorded a decision:",
            target: { label: truncate(r.summary, 120), href: "/iv/meetings" },
          })
        : null,
    };
  });
};

const moneyMoved: SourceDef = async (ctx, bound, limit) => {
  const key = sql<string>`${ivTransactions.id}::text`;
  const rows = await db
    .select({
      at: msIso(ivTransactions.occurredAt),
      key,
      transactionType: ivTransactions.transactionType,
      amount: ivTransactions.amount,
      currency: ivTransactions.currency,
      targetEntityId: ivTransactions.targetEntityId,
      ...actorColumns,
    })
    .from(ivTransactions)
    .leftJoin(profiles, eq(profiles.id, ivTransactions.createdBy))
    .where(and(eq(ivTransactions.programId, ctx.programId), olderThan(ivTransactions.occurredAt, key, bound)))
    .orderBy(...newestFirst(ivTransactions.occurredAt, key))
    .limit(limit);

  // Every IV participant sees money movements (agreed 2026-12-10); a linked
  // fund or venture is named only to viewers who may see it.
  const targetIds = [...new Set(rows.map((r) => r.targetEntityId).filter((id): id is string => id !== null))];
  const targets = new Map<string, { label: string; href: string }>();
  if (targetIds.length > 0) {
    const entities = await db
      .select()
      .from(ivEntities)
      .where(and(inArray(ivEntities.id, targetIds), isNull(ivEntities.archivedAt)));
    for (const e of entities) {
      if (
        canViewEntity({
          visibility: e.visibility,
          entityId: e.id,
          createdBy: e.createdBy,
          viewer: ctx.viewer,
          memberEntityIds: ctx.memberEntityIds,
        })
      ) {
        targets.set(e.id, { label: e.title, href: entityHref(e.entityType, e.slug) });
      }
    }
  }

  return rows.map((r) => {
    const actor = actorFor(r, ctx);
    const what = `${formatAmount(r.amount, r.currency)} ${TRANSACTION_LABELS[r.transactionType] ?? "transaction"}`;
    const entity = r.targetEntityId ? targets.get(r.targetEntityId) : undefined;
    return {
      at: r.at,
      key: r.key,
      item:
        actor === undefined
          ? null
          : item("money_moved", r.key, r.at, {
              actor,
              verb: entity ? `recorded a ${what} for` : `recorded a ${what} in`,
              target: entity ?? { label: "the IV treasury", href: "/iv/system" },
            }),
    };
  });
};

const SOURCES: Record<IVActivitySource, SourceDef> = {
  member_joined: memberJoined,
  entity_created: entityCreated,
  entity_joined: entityJoined,
  entity_updated: entityUpdated,
  comment_posted: commentPosted,
  document_added: documentAdded,
  session_scheduled: sessionScheduled,
  decision_recorded: decisionRecorded,
  money_moved: moneyMoved,
};

// Up to `need` visible items from one source, older than `bound`. Rows the
// viewer can't see are skipped, so it keeps scanning older rows until it has
// enough or the source runs out.
async function collect(ctx: Ctx, source: IVActivitySource, start: Bound, need: number): Promise<IVActivityItem[]> {
  const found: IVActivityItem[] = [];
  let bound = start;
  for (let round = 0; round < MAX_ROUNDS && found.length < need; round++) {
    const scanned = await SOURCES[source](ctx, bound, CHUNK);
    for (const s of scanned) if (s.item) found.push(s.item);
    if (scanned.length < CHUNK) break;
    const last = scanned.at(-1) as Scanned;
    bound = { at: last.at, key: last.key };
  }
  return found;
}

const compareNewestFirst = (a: IVActivityItem, b: IVActivityItem) =>
  a.occurredAt === b.occurredAt ? (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) : a.occurredAt < b.occurredAt ? 1 : -1;

export async function listIVActivity(
  viewer: ResolvedIVViewer,
  opts: { sources: readonly IVActivitySource[]; limit: number; cursor: string | null },
): Promise<IVActivityPage | { error: "forbidden" | "bad_cursor" }> {
  if (!viewer.programId || (!viewer.isParticipant && !viewer.isIVAdmin)) return { error: "forbidden" };
  const cursor = opts.cursor === null ? null : decodeActivityCursor(opts.cursor);
  if (opts.cursor !== null && !cursor) return { error: "bad_cursor" };

  const ctx: Ctx = {
    viewer,
    programId: viewer.programId,
    memberEntityIds: await listUserEntityMemberships(viewer.userId),
  };
  const limit = Math.min(Math.max(1, Math.floor(opts.limit)), ACTIVITY_PAGE_MAX);

  const perSource = await Promise.all(
    opts.sources.map((source) => collect(ctx, source, boundForSource(source, cursor), limit + 1)),
  );
  const merged = perSource.flat().sort(compareNewestFirst);
  const items = merged.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor: merged.length > limit && last ? encodeActivityCursor({ at: last.occurredAt, id: last.id }) : null,
  };
}
