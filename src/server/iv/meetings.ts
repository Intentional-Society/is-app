import { and, desc, eq, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import type { EventVisibility } from "@/lib/events";
import type {
  IVDecisionSummary,
  IVDocumentSummary,
  IVDocumentType,
  IVDocumentVisibility,
  IVEventSummary,
  IVPersonRef,
  IVVisibility,
} from "@/lib/iv/types";
import { toSlug } from "@/lib/slug";

import { db } from "../db";
import { events, profiles } from "../schema";
import { canViewDocument, listUserEntityMemberships, type ResolvedIVViewer, visibleEventIds } from "./access";
import { ivDecisions, ivDocuments, ivEvents } from "./schema";

// IV meetings are IS Web events (docs/design-events.md) owned by the IV
// program. The `events` row holds the schedule and visibility; `iv_events`
// holds the meeting record IV adds.

type IVEventExtras = {
  miroBoardUrl?: string | null;
  sharedNotesUrl?: string | null;
  minutesMarkdown?: string | null;
  recordingUrl?: string | null;
  taggedEntityIds?: string[];
};

export type CreateIVEventInput = IVEventExtras & {
  title: string;
  description?: string | null;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  location?: string | null;
  visibility: EventVisibility;
};

export type UpdateIVEventInput = IVEventExtras & {
  title?: string;
  description?: string | null;
  startsAt?: string;
  endsAt?: string;
  timeZone?: string;
  location?: string | null;
  visibility?: EventVisibility;
};

export type PublishEventToCommonsInput = {
  docType?: "meeting_summary" | "meeting_transcript";
  title?: string;
  markdownContent?: string;
};

export type CreateIVDecisionInput = {
  summary: string;
  rationale?: string | null;
  decidedAt?: string | null;
  eventId?: string | null;
  taggedEntityIds?: string[];
  participantIds?: string[];
  visibility?: IVVisibility;
};

// Decisions keep IV's own visibility values, where `members_only` means the
// members of the decision's tagged entities.
export function canViewMeetingRecord(opts: {
  visibility: string;
  taggedEntityIds: string[];
  authorId: string | null;
  viewer: ResolvedIVViewer;
  memberEntityIds: Set<string>;
}): boolean {
  const isMembersOnly = opts.visibility === "members_only";
  return canViewDocument({
    visibility: isMembersOnly ? "entity_restricted" : opts.visibility,
    allowedEntityIds: isMembersOnly ? opts.taggedEntityIds : [],
    uploadedBy: opts.authorId,
    viewer: opts.viewer,
    memberEntityIds: opts.memberEntityIds,
  });
}

// The IV program's events with their meeting record and creator. IV lists
// published events only: it never makes drafts and has no cancel flow.
export const selectIVEvents = () =>
  db
    .select({
      event: events,
      extras: ivEvents,
      creatorDisplayName: profiles.displayName,
      creatorSlug: profiles.slug,
    })
    .from(events)
    .leftJoin(ivEvents, eq(ivEvents.eventId, events.id))
    .leftJoin(profiles, eq(profiles.id, events.createdBy));

export type IVEventRow = Awaited<ReturnType<typeof selectIVEvents>>[number];

export const isIVProgramEvent = (programId: string) =>
  and(eq(events.programId, programId), eq(events.status, "published"));

export function mapIVEvent({ event, extras, creatorDisplayName, creatorSlug }: IVEventRow): IVEventSummary {
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    startsAt: event.startsAt.toISOString(),
    endsAt: event.endsAt.toISOString(),
    timeZone: event.timeZone,
    location: event.location,
    visibility: event.visibility as EventVisibility,
    miroBoardUrl: extras?.miroBoardUrl ?? null,
    sharedNotesUrl: extras?.sharedNotesUrl ?? null,
    minutesMarkdown: extras?.minutesMarkdown ?? null,
    recordingUrl: extras?.recordingUrl ?? null,
    createdBy: event.createdBy ? { id: event.createdBy, displayName: creatorDisplayName, slug: creatorSlug } : null,
    taggedEntityIds: extras?.taggedEntityIds ?? [],
  };
}

// The rows the viewer may see, in their original order.
export async function filterVisibleEvents(viewer: ResolvedIVViewer, rows: IVEventRow[]): Promise<IVEventRow[]> {
  const visible = await visibleEventIds(
    viewer,
    rows.map(({ event }) => ({ id: event.id, visibility: event.visibility })),
  );
  return rows.filter(({ event }) => visible.has(event.id));
}

async function loadIVEvent(programId: string, eventId: string): Promise<IVEventRow | undefined> {
  const [row] = await selectIVEvents().where(and(eq(events.id, eventId), isIVProgramEvent(programId)));
  return row;
}

function mapDecision(row: typeof ivDecisions.$inferSelect, createdBy: IVPersonRef | null): IVDecisionSummary {
  return {
    id: row.id,
    summary: row.summary,
    rationale: row.rationale,
    decidedAt: row.decidedAt.toISOString(),
    eventId: row.eventId,
    taggedEntityIds: row.taggedEntityIds,
    visibility: row.visibility as IVVisibility,
    createdBy,
  };
}

function mapDocument(row: typeof ivDocuments.$inferSelect, uploadedBy: IVPersonRef | null): IVDocumentSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    docType: row.docType as IVDocumentType,
    markdownContent: row.markdownContent,
    externalUrl: row.externalUrl,
    storagePath: row.storagePath,
    visibility: row.visibility as IVDocumentVisibility,
    allowedEntityIds: row.allowedEntityIds,
    taggedEntityIds: row.taggedEntityIds,
    eventId: row.eventId,
    uploadedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function loadPersonRef(profileId: string | null): Promise<IVPersonRef | null> {
  if (!profileId) return null;
  const [row] = await db
    .select({
      id: profiles.id,
      displayName: profiles.displayName,
      slug: profiles.slug,
    })
    .from(profiles)
    .where(eq(profiles.id, profileId));
  return row ?? { id: profileId, displayName: null, slug: null };
}

async function allocateUniqueDocumentSlug(programId: string, title: string): Promise<string> {
  const base = toSlug(title) || "iv-meeting-doc";
  const existing = await db
    .select({ slug: ivDocuments.slug })
    .from(ivDocuments)
    .where(and(eq(ivDocuments.programId, programId), sql`${ivDocuments.slug} LIKE ${`${base}%`}`));
  const taken = new Set(existing.map((r) => r.slug));
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) suffix++;
  return `${base}-${suffix}`;
}

export async function listIVEventsAndDecisions(viewer: ResolvedIVViewer): Promise<{
  events: IVEventSummary[];
  decisions: IVDecisionSummary[];
}> {
  if (!viewer.programId) {
    return { events: [], decisions: [] };
  }

  const memberEntityIds = await listUserEntityMemberships(viewer.userId);

  const eventRows = await selectIVEvents()
    .where(isIVProgramEvent(viewer.programId))
    .orderBy(desc(events.startsAt))
    .limit(50);
  const visibleEvents = (await filterVisibleEvents(viewer, eventRows)).map(mapIVEvent);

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
    .limit(50);

  const decisions = decisionRows
    .filter(({ decision }) =>
      canViewMeetingRecord({
        visibility: decision.visibility,
        taggedEntityIds: decision.taggedEntityIds,
        authorId: decision.createdBy,
        viewer,
        memberEntityIds,
      }),
    )
    .map(({ decision, authorDisplayName, authorSlug }) =>
      mapDecision(
        decision,
        decision.createdBy ? { id: decision.createdBy, displayName: authorDisplayName, slug: authorSlug } : null,
      ),
    );

  return { events: visibleEvents, decisions };
}

const MAX_TITLE_LENGTH = 200;

const trimmedOrNull = (value: string | null | undefined): string | null => value?.trim() || null;

const uuidArray = (ids: string[]): SQL =>
  sql`ARRAY[${sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  )}]::uuid[]`;

// The extras an input sets, as (iv_events column, value) pairs.
function extrasAssignments(input: IVEventExtras): Array<[AnyPgColumn, SQL]> {
  const out: Array<[AnyPgColumn, SQL]> = [];
  if (input.miroBoardUrl !== undefined) out.push([ivEvents.miroBoardUrl, sql`${trimmedOrNull(input.miroBoardUrl)}`]);
  if (input.sharedNotesUrl !== undefined) {
    out.push([ivEvents.sharedNotesUrl, sql`${trimmedOrNull(input.sharedNotesUrl)}`]);
  }
  if (input.minutesMarkdown !== undefined) out.push([ivEvents.minutesMarkdown, sql`${input.minutesMarkdown}`]);
  if (input.recordingUrl !== undefined) out.push([ivEvents.recordingUrl, sql`${trimmedOrNull(input.recordingUrl)}`]);
  if (input.taggedEntityIds !== undefined) {
    out.push([ivEvents.taggedEntityIds, uuidArray(Array.from(new Set(input.taggedEntityIds)))]);
  }
  return out;
}

const column = (col: AnyPgColumn): SQL => sql`${sql.identifier(col.name)}`;

// A writable-CTE step that creates or updates an event's iv_events row
// (docs/strategy-db-transactions.md, pattern 1).
function upsertExtras(eventIdSql: SQL, assignments: Array<[AnyPgColumn, SQL]>): SQL {
  const cols = [column(ivEvents.eventId), ...assignments.map(([col]) => column(col))];
  const vals = [eventIdSql, ...assignments.map(([, value]) => value)];
  const onConflict =
    assignments.length > 0
      ? sql`DO UPDATE SET ${sql.join(
          assignments.map(([col]) => sql`${column(col)} = EXCLUDED.${column(col)}`),
          sql`, `,
        )}`
      : sql`DO NOTHING`;
  return sql`INSERT INTO iv_events (${sql.join(cols, sql`, `)}) VALUES (${sql.join(vals, sql`, `)})
    ON CONFLICT (event_id) ${onConflict}`;
}

// An event's IV-program invitee row: the program's participants are invited
// unless the event is for its invitee list alone.
function syncProgramInvite(eventIdSql: SQL, programId: string, visibility: EventVisibility): SQL {
  return visibility === "invitees"
    ? sql`DELETE FROM event_invitees WHERE event_id = ${eventIdSql} AND program_id = ${programId}`
    : sql`INSERT INTO event_invitees (event_id, program_id) VALUES (${eventIdSql}, ${programId})
        ON CONFLICT (program_id, event_id) DO NOTHING`;
}

function validTimes(startsAt: string, endsAt: string): boolean {
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();
  return !Number.isNaN(start) && !Number.isNaN(end) && end > start;
}

export async function createIVEvent(
  viewer: ResolvedIVViewer,
  input: CreateIVEventInput,
): Promise<{ event: IVEventSummary } | { error: "forbidden" | "not_configured" | "invalid_input" }> {
  if (!viewer.programId) return { error: "not_configured" };
  if (!viewer.isParticipant && !viewer.isIVAdmin) return { error: "forbidden" };
  if (!viewer.userId) return { error: "forbidden" };

  const title = input.title.trim();
  if (!title || title.length > MAX_TITLE_LENGTH) return { error: "invalid_input" };
  if (!validTimes(input.startsAt, input.endsAt)) return { error: "invalid_input" };

  // One statement: the event, its meeting record, the creator's invite and
  // the program invite land together.
  const [created] = (await db.execute(sql`
    WITH new_event AS (
      INSERT INTO events (program_id, title, description, starts_at, ends_at, time_zone, location, status, visibility, created_by)
      VALUES (
        ${viewer.programId},
        ${title},
        ${trimmedOrNull(input.description)},
        ${new Date(input.startsAt).toISOString()}::timestamptz,
        ${new Date(input.endsAt).toISOString()}::timestamptz,
        ${input.timeZone},
        ${trimmedOrNull(input.location)},
        'published',
        ${input.visibility},
        ${viewer.userId}
      )
      RETURNING id
    ),
    extras AS (${upsertExtras(sql`(SELECT id FROM new_event)`, extrasAssignments(input))}),
    creator_invite AS (
      INSERT INTO event_invitees (event_id, profile_id) SELECT id, ${viewer.userId} FROM new_event
    ),
    program_invite AS (${syncProgramInvite(sql`(SELECT id FROM new_event)`, viewer.programId, input.visibility)})
    SELECT id FROM new_event
  `)) as unknown as { id: string }[];

  const row = await loadIVEvent(viewer.programId, created.id);
  if (!row) throw new Error("createIVEvent: created event not found");
  return { event: mapIVEvent(row) };
}

export async function updateIVEvent(
  viewer: ResolvedIVViewer,
  eventId: string,
  input: UpdateIVEventInput,
): Promise<{ event: IVEventSummary } | { error: "forbidden" | "not_found" | "invalid_input" }> {
  if (!viewer.programId) return { error: "not_found" };

  const existing = await loadIVEvent(viewer.programId, eventId);
  if (!existing) return { error: "not_found" };

  if (!viewer.isIVAdmin && (!viewer.userId || existing.event.createdBy !== viewer.userId)) {
    return { error: "forbidden" };
  }

  const eventSets: Array<[AnyPgColumn, SQL]> = [];
  if (input.title !== undefined) {
    const trimmed = input.title.trim();
    if (!trimmed || trimmed.length > MAX_TITLE_LENGTH) return { error: "invalid_input" };
    eventSets.push([events.title, sql`${trimmed}`]);
  }
  if (input.description !== undefined) eventSets.push([events.description, sql`${trimmedOrNull(input.description)}`]);
  if (input.startsAt !== undefined || input.endsAt !== undefined) {
    const startsAt = input.startsAt ?? existing.event.startsAt.toISOString();
    const endsAt = input.endsAt ?? existing.event.endsAt.toISOString();
    if (!validTimes(startsAt, endsAt)) return { error: "invalid_input" };
    eventSets.push([events.startsAt, sql`${new Date(startsAt).toISOString()}::timestamptz`]);
    eventSets.push([events.endsAt, sql`${new Date(endsAt).toISOString()}::timestamptz`]);
  }
  if (input.timeZone !== undefined) eventSets.push([events.timeZone, sql`${input.timeZone}`]);
  if (input.location !== undefined) eventSets.push([events.location, sql`${trimmedOrNull(input.location)}`]);
  if (input.visibility !== undefined) eventSets.push([events.visibility, sql`${input.visibility}`]);

  const extras = extrasAssignments(input);
  const id = sql`${existing.event.id}::uuid`;

  // One statement, so an edit spanning the event and its meeting record
  // lands whole.
  const steps: SQL[] = [];
  if (eventSets.length > 0) {
    const sets = sql.join(
      [...eventSets.map(([col, value]) => sql`${column(col)} = ${value}`), sql`updated_at = now()`],
      sql`, `,
    );
    steps.push(sql`UPDATE events SET ${sets} WHERE id = ${id}`);
  }
  if (extras.length > 0) steps.push(upsertExtras(id, extras));
  if (input.visibility !== undefined) steps.push(syncProgramInvite(id, viewer.programId, input.visibility));

  if (steps.length > 0) {
    const ctes = sql.join(
      steps.map((step, i) => sql`${sql.raw(`step_${i}`)} AS (${step})`),
      sql`, `,
    );
    await db.execute(sql`WITH ${ctes} SELECT 1`);
  }

  const updated = await loadIVEvent(viewer.programId, existing.event.id);
  if (!updated) return { error: "not_found" };
  return { event: mapIVEvent(updated) };
}

// A meeting's visibility tier as the nearest Learning Commons document tier.
const DOCUMENT_VISIBILITY_FOR_EVENT: Record<EventVisibility, IVDocumentVisibility> = {
  invitees: "private",
  program: "iv_internal",
  web: "is_web_public",
  public: "public",
};

export async function publishEventToCommons(
  viewer: ResolvedIVViewer,
  eventId: string,
  input: PublishEventToCommonsInput,
): Promise<{ document: IVDocumentSummary } | { error: "forbidden" | "not_found" | "invalid_input" }> {
  if (!viewer.programId) return { error: "not_found" };
  if (!viewer.isParticipant && !viewer.isIVAdmin) return { error: "forbidden" };
  if (!viewer.userId) return { error: "forbidden" };

  const row = await loadIVEvent(viewer.programId, eventId);
  if (!row || (await filterVisibleEvents(viewer, [row])).length === 0) return { error: "not_found" };
  const event = mapIVEvent(row);

  const docType = input.docType ?? "meeting_summary";
  const defaultTitle = docType === "meeting_transcript" ? `${event.title} — Transcript` : `${event.title} — Minutes`;
  const title = input.title?.trim() || defaultTitle;
  const markdownContent =
    input.markdownContent !== undefined ? input.markdownContent : (event.minutesMarkdown ?? event.description ?? "");
  const docVisibility = DOCUMENT_VISIBILITY_FOR_EVENT[event.visibility];

  const [existingDoc] = await db
    .select()
    .from(ivDocuments)
    .where(
      and(
        eq(ivDocuments.programId, viewer.programId),
        eq(ivDocuments.eventId, event.id),
        eq(ivDocuments.docType, docType),
      ),
    );

  if (existingDoc) {
    if (!viewer.isIVAdmin && event.createdBy?.id !== viewer.userId && existingDoc.uploadedBy !== viewer.userId) {
      return { error: "forbidden" };
    }
    const [updated] = await db
      .update(ivDocuments)
      .set({
        title,
        markdownContent,
        visibility: docVisibility,
        allowedEntityIds: [],
        taggedEntityIds: event.taggedEntityIds,
        updatedAt: new Date(),
      })
      .where(eq(ivDocuments.id, existingDoc.id))
      .returning();

    const uploader = await loadPersonRef(updated.uploadedBy);
    return { document: mapDocument(updated, uploader) };
  }

  const slug = await allocateUniqueDocumentSlug(viewer.programId, title);
  const [created] = await db
    .insert(ivDocuments)
    .values({
      programId: viewer.programId,
      slug,
      title,
      docType,
      markdownContent,
      visibility: docVisibility,
      allowedEntityIds: [],
      taggedEntityIds: event.taggedEntityIds,
      eventId: event.id,
      uploadedBy: viewer.userId,
    })
    .returning();

  const uploader = await loadPersonRef(created.uploadedBy);
  return { document: mapDocument(created, uploader) };
}

// Whether eventId names one of the IV program's events, for links from
// decisions and documents.
export async function isIVEventId(programId: string, eventId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.id, eventId), eq(events.programId, programId)));
  return Boolean(row);
}

export async function createIVDecision(
  viewer: ResolvedIVViewer,
  input: CreateIVDecisionInput,
): Promise<{ decision: IVDecisionSummary } | { error: "forbidden" | "not_configured" | "invalid_input" }> {
  if (!viewer.programId) return { error: "not_configured" };
  if (!viewer.isParticipant && !viewer.isIVAdmin) return { error: "forbidden" };
  if (!viewer.userId) return { error: "forbidden" };

  const summary = input.summary.trim();
  if (!summary || summary.length > 500) return { error: "invalid_input" };

  let decidedAt = new Date();
  if (input.decidedAt) {
    decidedAt = new Date(input.decidedAt);
    if (Number.isNaN(decidedAt.getTime())) return { error: "invalid_input" };
  }

  if (input.eventId && !(await isIVEventId(viewer.programId, input.eventId))) return { error: "invalid_input" };

  const taggedEntityIds = Array.from(new Set(input.taggedEntityIds ?? []));
  const participantIds = Array.from(new Set(input.participantIds ?? []));

  const [created] = await db
    .insert(ivDecisions)
    .values({
      programId: viewer.programId,
      summary,
      rationale: input.rationale?.trim() || null,
      decidedAt,
      eventId: input.eventId ?? null,
      taggedEntityIds,
      participantIds,
      visibility: input.visibility ?? "iv_internal",
      createdBy: viewer.userId,
    })
    .returning();

  const author = await loadPersonRef(created.createdBy);
  return { decision: mapDecision(created, author) };
}
