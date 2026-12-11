import { and, desc, eq, sql } from "drizzle-orm";

import type {
  IVDecisionSummary,
  IVDocumentSummary,
  IVDocumentType,
  IVDocumentVisibility,
  IVPersonRef,
  IVSessionSummary,
  IVVisibility,
} from "@/lib/iv/types";
import { toSlug } from "@/lib/slug";

import { db } from "../db";
import { profiles } from "../schema";
import { canViewDocument, listUserEntityMemberships, type ResolvedIVViewer } from "./access";
import { ivDecisions, ivDocuments, ivSessions } from "./schema";

export type CreateIVSessionInput = {
  title: string;
  description?: string | null;
  startsAt: string;
  endsAt?: string | null;
  locationOrUrl?: string | null;
  visibility?: IVVisibility;
  miroBoardUrl?: string | null;
  sharedNotesUrl?: string | null;
  minutesMarkdown?: string | null;
  recordingUrl?: string | null;
  taggedEntityIds?: string[];
};

export type UpdateIVSessionInput = {
  title?: string;
  description?: string | null;
  startsAt?: string;
  endsAt?: string | null;
  locationOrUrl?: string | null;
  visibility?: IVVisibility;
  miroBoardUrl?: string | null;
  sharedNotesUrl?: string | null;
  minutesMarkdown?: string | null;
  recordingUrl?: string | null;
  taggedEntityIds?: string[];
};

export type PublishSessionToCommonsInput = {
  docType?: "meeting_summary" | "meeting_transcript";
  title?: string;
  markdownContent?: string;
};

export type CreateIVDecisionInput = {
  summary: string;
  rationale?: string | null;
  decidedAt?: string | null;
  sessionId?: string | null;
  taggedEntityIds?: string[];
  participantIds?: string[];
  visibility?: IVVisibility;
};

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

function mapSession(row: typeof ivSessions.$inferSelect, host: IVPersonRef | null): IVSessionSummary {
  return {
    id: row.id,
    externalEventId: row.externalEventId,
    title: row.title,
    description: row.description,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt ? row.endsAt.toISOString() : null,
    locationOrUrl: row.locationOrUrl,
    visibility: row.visibility as IVVisibility,
    miroBoardUrl: row.miroBoardUrl,
    sharedNotesUrl: row.sharedNotesUrl,
    minutesMarkdown: row.minutesMarkdown,
    recordingUrl: row.recordingUrl,
    host,
    taggedEntityIds: row.taggedEntityIds,
  };
}

function mapDecision(row: typeof ivDecisions.$inferSelect, createdBy: IVPersonRef | null): IVDecisionSummary {
  return {
    id: row.id,
    summary: row.summary,
    rationale: row.rationale,
    decidedAt: row.decidedAt.toISOString(),
    sessionId: row.sessionId,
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
    sessionId: row.sessionId,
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

export async function listIVSessionsAndDecisions(viewer: ResolvedIVViewer): Promise<{
  sessions: IVSessionSummary[];
  decisions: IVDecisionSummary[];
}> {
  if (!viewer.programId) {
    return { sessions: [], decisions: [] };
  }

  const memberEntityIds = await listUserEntityMemberships(viewer.userId);

  const sessionRows = await db
    .select({
      session: ivSessions,
      hostDisplayName: profiles.displayName,
      hostSlug: profiles.slug,
    })
    .from(ivSessions)
    .leftJoin(profiles, eq(profiles.id, ivSessions.hostId))
    .where(eq(ivSessions.programId, viewer.programId))
    .orderBy(desc(ivSessions.startsAt))
    .limit(50);

  const sessions = sessionRows
    .filter(({ session }) =>
      canViewMeetingRecord({
        visibility: session.visibility,
        taggedEntityIds: session.taggedEntityIds,
        authorId: session.hostId,
        viewer,
        memberEntityIds,
      }),
    )
    .map(({ session, hostDisplayName, hostSlug }) =>
      mapSession(session, session.hostId ? { id: session.hostId, displayName: hostDisplayName, slug: hostSlug } : null),
    );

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

  return { sessions, decisions };
}

export async function createIVSession(
  viewer: ResolvedIVViewer,
  input: CreateIVSessionInput,
): Promise<{ session: IVSessionSummary } | { error: "forbidden" | "not_configured" | "invalid_input" }> {
  if (!viewer.programId) return { error: "not_configured" };
  if (!viewer.isParticipant && !viewer.isIVAdmin) return { error: "forbidden" };
  if (!viewer.userId) return { error: "forbidden" };

  const title = input.title.trim();
  if (!title || title.length > 200) return { error: "invalid_input" };

  const startsAt = new Date(input.startsAt);
  if (Number.isNaN(startsAt.getTime())) return { error: "invalid_input" };

  let endsAt: Date | null = null;
  if (input.endsAt) {
    endsAt = new Date(input.endsAt);
    if (Number.isNaN(endsAt.getTime())) return { error: "invalid_input" };
  }

  const taggedEntityIds = Array.from(new Set(input.taggedEntityIds ?? []));

  const [created] = await db
    .insert(ivSessions)
    .values({
      programId: viewer.programId,
      title,
      description: input.description?.trim() || null,
      startsAt,
      endsAt,
      locationOrUrl: input.locationOrUrl?.trim() || null,
      visibility: input.visibility ?? "iv_internal",
      miroBoardUrl: input.miroBoardUrl?.trim() || null,
      sharedNotesUrl: input.sharedNotesUrl?.trim() || null,
      minutesMarkdown: input.minutesMarkdown ?? null,
      recordingUrl: input.recordingUrl?.trim() || null,
      hostId: viewer.userId,
      taggedEntityIds,
    })
    .returning();

  const host = await loadPersonRef(created.hostId);
  return { session: mapSession(created, host) };
}

export async function updateIVSession(
  viewer: ResolvedIVViewer,
  sessionId: string,
  input: UpdateIVSessionInput,
): Promise<{ session: IVSessionSummary } | { error: "forbidden" | "not_found" | "invalid_input" }> {
  if (!viewer.programId) return { error: "not_found" };

  const [existing] = await db
    .select()
    .from(ivSessions)
    .where(and(eq(ivSessions.id, sessionId), eq(ivSessions.programId, viewer.programId)));
  if (!existing) return { error: "not_found" };

  if (!viewer.isIVAdmin && (!viewer.userId || existing.hostId !== viewer.userId)) {
    return { error: "forbidden" };
  }

  const updates: Partial<typeof ivSessions.$inferInsert> = {};

  if (input.title !== undefined) {
    const trimmed = input.title.trim();
    if (!trimmed || trimmed.length > 200) return { error: "invalid_input" };
    updates.title = trimmed;
  }
  if (input.description !== undefined) {
    updates.description = input.description?.trim() || null;
  }
  if (input.startsAt !== undefined) {
    const startsAt = new Date(input.startsAt);
    if (Number.isNaN(startsAt.getTime())) return { error: "invalid_input" };
    updates.startsAt = startsAt;
  }
  if (input.endsAt !== undefined) {
    if (input.endsAt === null) {
      updates.endsAt = null;
    } else {
      const endsAt = new Date(input.endsAt);
      if (Number.isNaN(endsAt.getTime())) return { error: "invalid_input" };
      updates.endsAt = endsAt;
    }
  }
  if (input.locationOrUrl !== undefined) {
    updates.locationOrUrl = input.locationOrUrl?.trim() || null;
  }
  if (input.visibility !== undefined) {
    updates.visibility = input.visibility;
  }
  if (input.miroBoardUrl !== undefined) {
    updates.miroBoardUrl = input.miroBoardUrl?.trim() || null;
  }
  if (input.sharedNotesUrl !== undefined) {
    updates.sharedNotesUrl = input.sharedNotesUrl?.trim() || null;
  }
  if (input.minutesMarkdown !== undefined) {
    updates.minutesMarkdown = input.minutesMarkdown;
  }
  if (input.recordingUrl !== undefined) {
    updates.recordingUrl = input.recordingUrl?.trim() || null;
  }
  if (input.taggedEntityIds !== undefined) {
    updates.taggedEntityIds = Array.from(new Set(input.taggedEntityIds));
  }

  const [updated] =
    Object.keys(updates).length > 0
      ? await db
          .update(ivSessions)
          .set({ ...updates, updatedAt: new Date() })
          .where(eq(ivSessions.id, existing.id))
          .returning()
      : [existing];

  const host = await loadPersonRef(updated.hostId);
  return { session: mapSession(updated, host) };
}

export async function publishSessionToCommons(
  viewer: ResolvedIVViewer,
  sessionId: string,
  input: PublishSessionToCommonsInput,
): Promise<{ document: IVDocumentSummary } | { error: "forbidden" | "not_found" | "invalid_input" }> {
  if (!viewer.programId) return { error: "not_found" };
  if (!viewer.isParticipant && !viewer.isIVAdmin) return { error: "forbidden" };
  if (!viewer.userId) return { error: "forbidden" };

  const [session] = await db
    .select()
    .from(ivSessions)
    .where(and(eq(ivSessions.id, sessionId), eq(ivSessions.programId, viewer.programId)));
  if (!session) return { error: "not_found" };

  const memberEntityIds = await listUserEntityMemberships(viewer.userId);
  if (
    !canViewMeetingRecord({
      visibility: session.visibility,
      taggedEntityIds: session.taggedEntityIds,
      authorId: session.hostId,
      viewer,
      memberEntityIds,
    })
  ) {
    return { error: "not_found" };
  }

  const docType = input.docType ?? "meeting_summary";
  const defaultTitle =
    docType === "meeting_transcript" ? `${session.title} — Transcript` : `${session.title} — Minutes`;
  const title = input.title?.trim() || defaultTitle;
  const markdownContent =
    input.markdownContent !== undefined
      ? input.markdownContent
      : (session.minutesMarkdown ?? session.description ?? "");

  // `iv_sessions` supports `members_only`, whereas `iv_documents` enforces `entity_restricted`.
  const docVisibility: IVDocumentVisibility =
    session.visibility === "members_only" ? "entity_restricted" : (session.visibility as IVDocumentVisibility);
  const allowedEntityIds = session.visibility === "members_only" ? session.taggedEntityIds : [];

  const [existingDoc] = await db
    .select()
    .from(ivDocuments)
    .where(
      and(
        eq(ivDocuments.programId, viewer.programId),
        eq(ivDocuments.sessionId, session.id),
        eq(ivDocuments.docType, docType),
      ),
    );

  if (existingDoc) {
    if (!viewer.isIVAdmin && session.hostId !== viewer.userId && existingDoc.uploadedBy !== viewer.userId) {
      return { error: "forbidden" };
    }
    const [updated] = await db
      .update(ivDocuments)
      .set({
        title,
        markdownContent,
        visibility: docVisibility,
        allowedEntityIds,
        taggedEntityIds: session.taggedEntityIds,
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
      allowedEntityIds,
      taggedEntityIds: session.taggedEntityIds,
      sessionId: session.id,
      uploadedBy: viewer.userId,
    })
    .returning();

  const uploader = await loadPersonRef(created.uploadedBy);
  return { document: mapDocument(created, uploader) };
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

  if (input.sessionId) {
    const [session] = await db
      .select({ id: ivSessions.id })
      .from(ivSessions)
      .where(and(eq(ivSessions.id, input.sessionId), eq(ivSessions.programId, viewer.programId)));
    if (!session) return { error: "invalid_input" };
  }

  const taggedEntityIds = Array.from(new Set(input.taggedEntityIds ?? []));
  const participantIds = Array.from(new Set(input.participantIds ?? []));

  const [created] = await db
    .insert(ivDecisions)
    .values({
      programId: viewer.programId,
      summary,
      rationale: input.rationale?.trim() || null,
      decidedAt,
      sessionId: input.sessionId ?? null,
      taggedEntityIds,
      participantIds,
      visibility: input.visibility ?? "iv_internal",
      createdBy: viewer.userId,
    })
    .returning();

  const author = await loadPersonRef(created.createdBy);
  return { decision: mapDecision(created, author) };
}
