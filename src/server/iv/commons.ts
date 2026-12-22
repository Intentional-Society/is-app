import { and, desc, eq, ilike, or, sql } from "drizzle-orm";

import { ACCESS_AUDIENCE_LABELS } from "@/lib/access";
import { IV_DOCUMENT_TYPES, type IVDocumentDetail, type IVDocumentSummary, type IVDocumentType } from "@/lib/iv/types";
import { toSlug } from "@/lib/slug";

import { db } from "../db";
import { profiles } from "../schema";
import { canSeeIV, ivAccessOf, ivVisibleTo, ivVisibleToFromInput, type ResolvedIVViewer } from "./access";
import {
  extractCommonsFileName,
  MAX_COMMONS_UPLOAD_BYTES,
  signCommonsDownloadUrl,
  uploadCommonsFile,
} from "./commons-storage";
import { isIVEventId } from "./meetings";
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
  access?: unknown;
  taggedEntityIds?: string[];
  eventId?: string | null;
};

export type UpdateIVDocumentInput = {
  title?: string;
  docType?: IVDocumentType;
  markdownContent?: string;
  externalUrl?: string | null;
  access?: unknown;
  taggedEntityIds?: string[];
  eventId?: string | null;
};

const isOneOf = <T extends string>(allowed: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value);

function canEditDocument(uploadedBy: string | null, viewer: ResolvedIVViewer): boolean {
  return viewer.isIVAdmin || (viewer.userId !== null && uploadedBy === viewer.userId);
}

function toDocumentSummary(
  viewer: ResolvedIVViewer,
  doc: typeof ivDocuments.$inferSelect,
  uploaderDisplayName: string | null,
  uploaderSlug: string | null,
): IVDocumentSummary {
  return {
    id: doc.id,
    slug: doc.slug,
    title: doc.title,
    docType: doc.docType as IVDocumentType,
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

  const rows = await db
    .select({
      doc: ivDocuments,
      uploaderDisplayName: profiles.displayName,
      uploaderSlug: profiles.slug,
    })
    .from(ivDocuments)
    .leftJoin(profiles, eq(profiles.id, ivDocuments.uploadedBy))
    .where(and(...conditions))
    .orderBy(desc(ivDocuments.updatedAt))
    .limit(50);

  return rows.map(({ doc, uploaderDisplayName, uploaderSlug }) =>
    toDocumentSummary(viewer, doc, uploaderDisplayName, uploaderSlug),
  );
}

export async function createIVDocument(
  viewer: ResolvedIVViewer,
  input: CreateIVDocumentInput,
): Promise<{ document: IVDocumentDetail } | { error: "forbidden" | "not_configured" | "invalid_input" }> {
  if (!viewer.programId) return { error: "not_configured" };
  if ((!viewer.isParticipant && !viewer.isIVAdmin) || !viewer.userId) return { error: "forbidden" };

  const title = input.title.trim();
  if (!title || title.length > 200) return { error: "invalid_input" };

  const docType: IVDocumentType = input.docType && isOneOf(IV_DOCUMENT_TYPES, input.docType) ? input.docType : "note";
  const visibleTo = await ivVisibleToFromInput(viewer, input.access ?? { audience: "program" });
  if (!visibleTo) return { error: "invalid_input" };
  const markdownContent = input.markdownContent ?? "";
  const taggedEntityIds = Array.from(new Set(input.taggedEntityIds ?? []));
  const eventId = input.eventId ?? null;
  if (eventId && !(await isIVEventId(viewer.programId, eventId))) return { error: "invalid_input" };

  const slug = await allocateUniqueDocumentSlug(viewer.programId, title);

  const [created] = await db
    .insert(ivDocuments)
    .values({
      programId: viewer.programId,
      slug,
      title,
      docType,
      markdownContent,
      externalUrl: input.externalUrl ?? null,
      visibleTo,
      taggedEntityIds,
      eventId,
      uploadedBy: viewer.userId,
    })
    .returning();

  const [uploader] = await db
    .select({ displayName: profiles.displayName, slug: profiles.slug })
    .from(profiles)
    .where(eq(profiles.id, viewer.userId));

  return {
    document: {
      ...toDocumentSummary(viewer, created, uploader?.displayName ?? null, uploader?.slug ?? null),
      downloadUrl: null,
      fileName: null,
      canEdit: true,
    },
  };
}

export async function getIVDocumentBySlug(
  viewer: ResolvedIVViewer,
  slug: string,
): Promise<{ document: IVDocumentDetail } | { error: "not_found" }> {
  if (!viewer.programId) return { error: "not_found" };

  const [row] = await db
    .select({
      doc: ivDocuments,
      uploaderDisplayName: profiles.displayName,
      uploaderSlug: profiles.slug,
    })
    .from(ivDocuments)
    .leftJoin(profiles, eq(profiles.id, ivDocuments.uploadedBy))
    .where(and(eq(ivDocuments.programId, viewer.programId), eq(ivDocuments.slug, slug)));

  if (!row || !canSeeIV(viewer, { visibleTo: row.doc.visibleTo, createdBy: row.doc.uploadedBy })) {
    return { error: "not_found" };
  }

  const downloadUrl = await signCommonsDownloadUrl(row.doc.storagePath);

  return {
    document: {
      ...toDocumentSummary(viewer, row.doc, row.uploaderDisplayName, row.uploaderSlug),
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
  if (input.docType !== undefined) {
    if (!isOneOf(IV_DOCUMENT_TYPES, input.docType)) return { error: "invalid_input" };
    updates.docType = input.docType;
  }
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

  const lowerName = file.name.toLowerCase();
  const isTextMarkdown = lowerName.endsWith(".md") || lowerName.endsWith(".txt");
  const shouldPopulateMarkdown = isTextMarkdown && row.markdownContent.trim() === "";

  const updates: Partial<typeof ivDocuments.$inferInsert> = { storagePath };
  if (shouldPopulateMarkdown) {
    updates.markdownContent = new TextDecoder("utf-8").decode(file.bytes);
  }

  await db.update(ivDocuments).set(updates).where(eq(ivDocuments.id, row.id));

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
