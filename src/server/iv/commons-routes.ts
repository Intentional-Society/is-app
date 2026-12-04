import { Hono } from "hono";
import { validator } from "hono/validator";

import { IV_DOCUMENT_TYPES, IV_DOCUMENT_VISIBILITIES, type IVDocumentType } from "@/lib/iv/types";

import { type ApiVariables, isUuid } from "../auth-middleware";
import { asObject, NOT_AN_OBJECT, type Parsed } from "../parse";
import { resolveIVProgram, resolveIVViewer } from "./access";
import {
  attachIVDocumentFile,
  type CreateIVDocumentInput,
  createIVDocument,
  exportIVDocumentMarkdown,
  getIVDocumentBySlug,
  listIVDocuments,
  type UpdateIVDocumentInput,
  updateIVDocumentBySlug,
} from "./commons";
import { MAX_COMMONS_UPLOAD_BYTES } from "./commons-storage";

const JSON_MEDIA_TYPE = /^application\/([\w.-]+\+)?json$/i;

const jsonBody = <T extends object>(parse: (body: unknown) => Parsed<T>) =>
  validator("json", (body, c) => {
    const mediaType = c.req.header("content-type")?.split(";")[0].trim() ?? "";
    if (!JSON_MEDIA_TYPE.test(mediaType)) return c.json({ error: "Content-Type must be application/json" }, 400);
    const parsed = parse(body);
    if ("error" in parsed) return c.json({ error: (parsed as { error: string }).error }, 400);
    return parsed;
  });

const isOneOf = <T extends string>(allowed: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value);

function parseUuidArray(value: unknown, field: string): Parsed<string[]> {
  if (!Array.isArray(value)) return { error: `${field} must be an array of UUIDs` };
  for (const item of value) {
    if (!isUuid(item)) return { error: `${field} must contain valid UUIDs` };
  }
  return value as string[];
}

function parseExternalUrl(value: unknown): Parsed<string | null> {
  if (value === null) return null;
  if (typeof value !== "string") return { error: "externalUrl must be a string or null" };
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { error: "externalUrl must use http:// or https://" };
    }
    return parsed.toString();
  } catch {
    return { error: "externalUrl must be a valid URL" };
  }
}

function parseDocumentCreate(body: unknown): Parsed<CreateIVDocumentInput> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (typeof obj.title !== "string" || obj.title.trim() === "") {
    return { error: "title must be a non-empty string" };
  }

  const out: CreateIVDocumentInput = { title: obj.title };

  if (obj.docType !== undefined) {
    if (!isOneOf(IV_DOCUMENT_TYPES, obj.docType)) return { error: "invalid docType" };
    out.docType = obj.docType;
  }
  if (obj.markdownContent !== undefined) {
    if (typeof obj.markdownContent !== "string") return { error: "markdownContent must be a string" };
    out.markdownContent = obj.markdownContent;
  }
  if (obj.externalUrl !== undefined) {
    const url = parseExternalUrl(obj.externalUrl);
    if (url !== null && typeof url === "object") return url;
    out.externalUrl = url;
  }
  if (obj.visibility !== undefined) {
    if (!isOneOf(IV_DOCUMENT_VISIBILITIES, obj.visibility)) return { error: "invalid visibility" };
    out.visibility = obj.visibility;
  }
  if (obj.allowedEntityIds !== undefined) {
    const ids = parseUuidArray(obj.allowedEntityIds, "allowedEntityIds");
    if ("error" in ids) return ids;
    out.allowedEntityIds = ids;
  }
  if (obj.taggedEntityIds !== undefined) {
    const ids = parseUuidArray(obj.taggedEntityIds, "taggedEntityIds");
    if ("error" in ids) return ids;
    out.taggedEntityIds = ids;
  }
  if (obj.sessionId !== undefined) {
    if (obj.sessionId !== null && !isUuid(obj.sessionId)) {
      return { error: "sessionId must be a UUID or null" };
    }
    out.sessionId = obj.sessionId as string | null;
  }

  return out;
}

function parseDocumentUpdate(body: unknown): Parsed<UpdateIVDocumentInput> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;

  const out: UpdateIVDocumentInput = {};

  if (obj.title !== undefined) {
    if (typeof obj.title !== "string" || obj.title.trim() === "") {
      return { error: "title must be a non-empty string" };
    }
    out.title = obj.title;
  }
  if (obj.docType !== undefined) {
    if (!isOneOf(IV_DOCUMENT_TYPES, obj.docType)) return { error: "invalid docType" };
    out.docType = obj.docType;
  }
  if (obj.markdownContent !== undefined) {
    if (typeof obj.markdownContent !== "string") return { error: "markdownContent must be a string" };
    out.markdownContent = obj.markdownContent;
  }
  if (obj.externalUrl !== undefined) {
    const url = parseExternalUrl(obj.externalUrl);
    if (url !== null && typeof url === "object") return url;
    out.externalUrl = url;
  }
  if (obj.visibility !== undefined) {
    if (!isOneOf(IV_DOCUMENT_VISIBILITIES, obj.visibility)) return { error: "invalid visibility" };
    out.visibility = obj.visibility;
  }
  if (obj.allowedEntityIds !== undefined) {
    const ids = parseUuidArray(obj.allowedEntityIds, "allowedEntityIds");
    if ("error" in ids) return ids;
    out.allowedEntityIds = ids;
  }
  if (obj.taggedEntityIds !== undefined) {
    const ids = parseUuidArray(obj.taggedEntityIds, "taggedEntityIds");
    if ("error" in ids) return ids;
    out.taggedEntityIds = ids;
  }
  if (obj.sessionId !== undefined) {
    if (obj.sessionId !== null && !isUuid(obj.sessionId)) {
      return { error: "sessionId must be a UUID or null" };
    }
    out.sessionId = obj.sessionId as string | null;
  }

  return out;
}

export const commonsRoutes = new Hono<{ Variables: ApiVariables }>()
  .get("/", async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const q = c.req.query("q");
    const docTypeParam = c.req.query("docType");
    const entityIdParam = c.req.query("entityId");

    const docType: IVDocumentType | undefined = isOneOf(IV_DOCUMENT_TYPES, docTypeParam) ? docTypeParam : undefined;
    const entityId = entityIdParam && isUuid(entityIdParam) ? entityIdParam : undefined;

    const documents = await listIVDocuments({ viewer, query: q, docType, entityId });
    return c.json({
      viewer: { tier: viewer.tier, isParticipant: viewer.isParticipant, isIVAdmin: viewer.isIVAdmin },
      documents,
    });
  })
  .post("/", jsonBody(parseDocumentCreate), async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await createIVDocument(viewer, c.req.valid("json"));
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "not_configured" ? 404 : 400;
      return c.json({ error: result.error }, status);
    }
    return c.json({ document: result.document }, 201);
  })
  .get("/:slug", async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await getIVDocumentBySlug(viewer, c.req.param("slug"));
    if ("error" in result) return c.json({ error: "not_found" as const }, 404);
    return c.json({ document: result.document });
  })
  .patch("/:slug", jsonBody(parseDocumentUpdate), async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await updateIVDocumentBySlug(viewer, c.req.param("slug"), c.req.valid("json"));
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "invalid_input" ? 400 : 404;
      return c.json({ error: result.error }, status);
    }
    return c.json({ document: result.document });
  })
  .post("/:slug/file", async (c) => {
    const formData = await c.req.formData().catch(() => null);
    if (!formData) {
      return c.json({ error: "Invalid multipart form data" }, 400);
    }
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return c.json({ error: "file field is required" }, 400);
    }
    if (file.size > MAX_COMMONS_UPLOAD_BYTES) {
      return c.json({ error: "File exceeds the 20 MB upload limit" }, 400);
    }

    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await attachIVDocumentFile(viewer, c.req.param("slug"), {
      name: file.name || "artifact",
      type: file.type || "application/octet-stream",
      bytes,
    });
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "invalid_input" ? 400 : 404;
      return c.json({ error: result.error }, status);
    }
    return c.json({ document: result.document });
  })
  .get("/:slug/export.md", async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await exportIVDocumentMarkdown(viewer, c.req.param("slug"));
    if ("error" in result) return c.json({ error: "not_found" as const }, 404);
    return c.body(result.markdown, 200, {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${result.filename}"`,
    });
  });
