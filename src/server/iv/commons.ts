import { and, desc, eq, getTableColumns, ilike, or, type SQL, sql } from "drizzle-orm";

import { ACCESS_AUDIENCE_LABELS, type AccessInput } from "@/lib/access";
import type { IVDocumentDetail, IVDocumentSummary, IVDocumentType } from "@/lib/iv/types";
import { toSlug } from "@/lib/slug";

import { db } from "../db";
import { profiles } from "../schema";
import { canSeeIV, ivAccessOf, ivVisibleTo, ivVisibleToFromInput, type ResolvedIVViewer } from "./access";
import {
  extractCommonsFileName,
  MAX_COMMONS_UPLOAD_BYTES,
  removeCommonsFile,
  signCommonsDownloadUrl,
  uploadCommonsFile,
} from "./commons-storage";
import { isIVEventId, loadIVEvent, mapIVEvent } from "./meetings";
import { ivDocuments } from "./schema";

export type ListDocumentsFilter = {
  viewer: ResolvedIVViewer;
  query?: string;
  docType?: IVDocumentType;
  entityId?: string;
};

export type CreateIVDocumentInput = {
  title: string;
  docType?: IVDocumentType;
  markdownContent?: string;
  externalUrl?: string | null;
  // An authoring preset ({ audience, entityIds }); defaults to the program.
  access?: AccessInput;
  taggedEntityIds?: string[];
  eventId?: string | null;
};

export type UpdateIVDocumentInput = {
  title?: string;
  docType?: IVDocumentType;
  markdownContent?: string;
  externalUrl?: string | null;
  access?: AccessInput;
  taggedEntityIds?: string[];
  eventId?: string | null;
};

function canEditDocument(uploadedBy: string | null, viewer: ResolvedIVViewer): boolean {
  return viewer.isIVAdmin || uploadedBy === viewer.userId;
}

// The list shows three lines of each document. A transcript can be very long.
const excerpt = sql<string>`left(${ivDocuments.markdownContent}, 500)`;

// Documents with their uploader; toDocumentSummary shapes a row.
const selectDocuments = (
  markdownContent: SQL<string> | typeof ivDocuments.markdownContent = ivDocuments.markdownContent,
) =>
  db
    .select({
      doc: { ...getTableColumns(ivDocuments), markdownContent },
      uploaderDisplayName: profiles.displayName,
      uploaderSlug: profiles.slug,
    })
    .from(ivDocuments)
    .leftJoin(profiles, eq(profiles.id, ivDocuments.uploadedBy));

function toDocumentSummary(
  viewer: ResolvedIVViewer,
  { doc, uploaderDisplayName, uploaderSlug }: Awaited<ReturnType<typeof selectDocuments>>[number],
): IVDocumentSummary {
  return {
    id: doc.id,
    slug: doc.slug,
    title: doc.title,
    docType: doc.docType,
    markdownContent: doc.markdownContent,
    externalUrl: doc.externalUrl,
    storagePath: doc.storagePath,
    access: ivAccessOf(viewer, doc.visibleTo),
    taggedEntityIds: doc.taggedEntityIds,
    eventId: doc.eventId,
    uploadedBy: doc.uploadedBy ? { id: doc.uploadedBy, displayName: uploaderDisplayName, slug: uploaderSlug } : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

async function allocateUniqueDocumentSlug(programId: string, title: string): Promise<string> {
  const base = toSlug(title) || "commons-doc";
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

export async function listIVDocuments(filter: ListDocumentsFilter): Promise<IVDocumentSummary[]> {
  const { viewer, query, docType, entityId } = filter;
  if (!viewer.programId) return [];

  const conditions = [
    eq(ivDocuments.programId, viewer.programId),
    ivVisibleTo(viewer, { visibleTo: ivDocuments.visibleTo, createdBy: ivDocuments.uploadedBy }),
  ];
  if (docType) conditions.push(eq(ivDocuments.docType, docType));
  if (entityId) conditions.push(sql`${entityId}::uuid = ANY(${ivDocuments.taggedEntityIds})`);

  const trimmed = query?.trim();
  if (trimmed) {
    const pattern = `%${trimmed}%`;
    const searchCond = or(ilike(ivDocuments.title, pattern), ilike(ivDocuments.markdownContent, pattern));
    if (searchCond) conditions.push(searchCond);
  }

  const rows = await selectDocuments(excerpt)
    .where(and(...conditions))
    .orderBy(desc(ivDocuments.updatedAt))
    .limit(50);

  return rows.map((row) => toDocumentSummary(viewer, row));
}

export async function createIVDocument(
  viewer: ResolvedIVViewer,
  input: CreateIVDocumentInput,
): Promise<{ document: IVDocumentDetail } | { error: "forbidden" | "not_configured" | "invalid_input" }> {
  if (!viewer.programId) return { error: "not_configured" };
  if (!viewer.isParticipant && !viewer.isIVAdmin) return { error: "forbidden" };

  const title = input.title.trim();
  if (!title || title.length > 200) return { error: "invalid_input" };

  const visibleTo = await ivVisibleToFromInput(viewer, input.access ?? { audience: "program" });
  if (!visibleTo) return { error: "invalid_input" };
  const markdownContent = input.markdownContent ?? "";
  const taggedEntityIds = Array.from(new Set(input.taggedEntityIds ?? []));
  const eventId = input.eventId ?? null;
  if (eventId && !(await isIVEventId(viewer.programId, eventId))) return { error: "invalid_input" };

  const slug = await allocateUniqueDocumentSlug(viewer.programId, title);

  await db.insert(ivDocuments).values({
    programId: viewer.programId,
    slug,
    title,
    docType: input.docType ?? "note",
    markdownContent,
    externalUrl: input.externalUrl ?? null,
    visibleTo,
    taggedEntityIds,
    eventId,
    uploadedBy: viewer.userId,
  });
  const result = await getIVDocumentBySlug(viewer, slug);
  if ("error" in result) throw new Error(`createIVDocument: ${slug} is missing after its insert`);
  return result;
}

export async function getIVDocumentBySlug(
  viewer: ResolvedIVViewer,
  slug: string,
): Promise<{ document: IVDocumentDetail } | { error: "not_found" }> {
  if (!viewer.programId) return { error: "not_found" };

  const [row] = await selectDocuments().where(
    and(eq(ivDocuments.programId, viewer.programId), eq(ivDocuments.slug, slug)),
  );

  if (!row || !canSeeIV(viewer, { visibleTo: row.doc.visibleTo, createdBy: row.doc.uploadedBy })) {
    return { error: "not_found" };
  }

  const downloadUrl = await signCommonsDownloadUrl(row.doc.storagePath);

  return {
    document: {
      ...toDocumentSummary(viewer, row),
      downloadUrl,
      fileName: extractCommonsFileName(row.doc.storagePath),
      canEdit: canEditDocument(row.doc.uploadedBy, viewer),
    },
  };
}

async function loadDocumentWithEditCheck(
  viewer: ResolvedIVViewer,
  slug: string,
): Promise<{ ok: true; row: typeof ivDocuments.$inferSelect } | { ok: false; error: "not_found" | "forbidden" }> {
  if (!viewer.programId) return { ok: false, error: "not_found" };

  const [row] = await db
    .select()
    .from(ivDocuments)
    .where(and(eq(ivDocuments.programId, viewer.programId), eq(ivDocuments.slug, slug)));

  if (!row) return { ok: false, error: "not_found" };

  if (!canEditDocument(row.uploadedBy, viewer)) {
    const visible = canSeeIV(viewer, { visibleTo: row.visibleTo, createdBy: row.uploadedBy });
    return { ok: false, error: visible ? "forbidden" : "not_found" };
  }

  return { ok: true, row };
}

export async function updateIVDocumentBySlug(
  viewer: ResolvedIVViewer,
  slug: string,
  input: UpdateIVDocumentInput,
): Promise<{ document: IVDocumentDetail } | { error: "not_found" | "forbidden" | "invalid_input" }> {
  const check = await loadDocumentWithEditCheck(viewer, slug);
  if (!check.ok) return { error: check.error };
  const { row } = check;

  const updates: Partial<typeof ivDocuments.$inferInsert> = {};
  if (input.title !== undefined) {
    const title = input.title.trim();
    if (!title || title.length > 200) return { error: "invalid_input" };
    updates.title = title;
  }
  if (input.docType !== undefined) updates.docType = input.docType;
  if (input.markdownContent !== undefined) {
    updates.markdownContent = input.markdownContent;
  }
  if (input.externalUrl !== undefined) {
    updates.externalUrl = input.externalUrl;
  }
  if (input.access !== undefined) {
    const visibleTo = await ivVisibleToFromInput(viewer, input.access);
    if (!visibleTo) return { error: "invalid_input" };
    updates.visibleTo = visibleTo;
  }
  if (input.taggedEntityIds !== undefined) {
    updates.taggedEntityIds = Array.from(new Set(input.taggedEntityIds));
  }
  if (input.eventId !== undefined) {
    if (input.eventId !== null && viewer.programId && !(await isIVEventId(viewer.programId, input.eventId))) {
      return { error: "invalid_input" };
    }
    updates.eventId = input.eventId;
  }

  if (Object.keys(updates).length > 0) {
    await db.update(ivDocuments).set(updates).where(eq(ivDocuments.id, row.id));
  }

  return getIVDocumentBySlug(viewer, slug);
}

export async function attachIVDocumentFile(
  viewer: ResolvedIVViewer,
  slug: string,
  file: { name: string; type: string; bytes: Uint8Array },
): Promise<{ document: IVDocumentDetail } | { error: "not_found" | "forbidden" | "invalid_input" }> {
  const check = await loadDocumentWithEditCheck(viewer, slug);
  if (!check.ok) return { error: check.error };
  const { row } = check;

  if (!viewer.programId) return { error: "not_found" };
  if (file.bytes.byteLength > MAX_COMMONS_UPLOAD_BYTES) return { error: "invalid_input" };

  const storagePath = await uploadCommonsFile(viewer.programId, row.id, file.name, file.bytes, file.type);

  const updates: Partial<typeof ivDocuments.$inferInsert> = { storagePath };
  if (/\.(md|txt)$/i.test(file.name) && row.markdownContent.trim() === "") {
    const markdown = new TextDecoder("utf-8").decode(file.bytes);
    // A NUL means it isn't UTF-8 (Windows tools write UTF-16), and Postgres text
    // can't hold one.
    if (!markdown.includes("\0")) updates.markdownContent = markdown;
  }
  await db.update(ivDocuments).set(updates).where(eq(ivDocuments.id, row.id));
  if (row.storagePath && row.storagePath !== storagePath) await removeCommonsFile(row.storagePath);

  return getIVDocumentBySlug(viewer, slug);
}

export async function exportIVDocumentMarkdown(
  viewer: ResolvedIVViewer,
  slug: string,
): Promise<{ filename: string; markdown: string } | { error: "not_found" }> {
  const result = await getIVDocumentBySlug(viewer, slug);
  if ("error" in result) return result;
  const { document } = result;

  const lines: string[] = [`# ${document.title}`, ""];
  const meta: string[] = [
    `Type: ${document.docType}`,
    `Visible to: ${ACCESS_AUDIENCE_LABELS[document.access.audience]}`,
  ];
  if (document.uploadedBy?.displayName) meta.push(`Author: ${document.uploadedBy.displayName}`);
  if (document.externalUrl) meta.push(`External URL: ${document.externalUrl}`);
  lines.push(`> ${meta.join(" | ")}`, "");
  if (document.markdownContent) {
    lines.push(document.markdownContent);
  }

  return {
    filename: `${document.slug}.md`,
    markdown: `${lines.join("\n").trimEnd()}\n`,
  };
}

export type PublishEventToCommonsInput = {
  title?: string;
  docType?: "meeting_summary" | "meeting_transcript";
  markdownContent?: string;
};

// Puts a meeting's minutes in Learning Commons, for the meeting's own audience.
// Publishing again updates the same document, which its host, its uploader and
// IV admins may do.
export async function publishEventToCommons(
  viewer: ResolvedIVViewer,
  eventId: string,
  input: PublishEventToCommonsInput,
): Promise<{ document: IVDocumentSummary } | { error: "forbidden" | "not_found" }> {
  if (!viewer.programId) return { error: "not_found" };
  if (!viewer.isParticipant && !viewer.isIVAdmin) return { error: "forbidden" };

  const eventRow = await loadIVEvent(viewer.programId, eventId);
  if (!eventRow || !canSeeIV(viewer, eventRow.event)) return { error: "not_found" };
  const event = mapIVEvent(eventRow);

  const docType = input.docType ?? "meeting_summary";
  const suffix = docType === "meeting_transcript" ? "Transcript" : "Minutes";
  const content = {
    title: input.title?.trim() || `${event.title} — ${suffix}`,
    markdownContent: input.markdownContent ?? (event.minutesMarkdown || event.description || ""),
    visibleTo: eventRow.event.visibleTo,
    taggedEntityIds: event.taggedEntityIds,
  };

  const [published] = await db
    .select({ id: ivDocuments.id, uploadedBy: ivDocuments.uploadedBy })
    .from(ivDocuments)
    .where(
      and(
        eq(ivDocuments.programId, viewer.programId),
        eq(ivDocuments.eventId, event.id),
        eq(ivDocuments.docType, docType),
      ),
    );
  if (published && !canEditDocument(published.uploadedBy, viewer) && event.createdBy?.id !== viewer.userId) {
    return { error: "forbidden" };
  }

  const [{ id }] = published
    ? await db
        .update(ivDocuments)
        .set(content)
        .where(eq(ivDocuments.id, published.id))
        .returning({ id: ivDocuments.id })
    : await db
        .insert(ivDocuments)
        .values({
          ...content,
          programId: viewer.programId,
          slug: await allocateUniqueDocumentSlug(viewer.programId, content.title),
          docType,
          eventId: event.id,
          uploadedBy: viewer.userId,
        })
        .returning({ id: ivDocuments.id });
  const [row] = await selectDocuments().where(eq(ivDocuments.id, id));
  return { document: toDocumentSummary(viewer, row) };
}
