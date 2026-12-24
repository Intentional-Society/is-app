import { Hono } from "hono";

import { isOneOf, isUuid } from "@/lib/guards";
import { IV_DOCUMENT_TYPES, type IVDocumentType } from "@/lib/iv/types";

import { jsonBody } from "../http";
import { line, listOf, nullable, objectParser, oneOf, text, uuid } from "../parse";
import {
  attachIVDocumentFile,
  createIVDocument,
  exportIVDocumentMarkdown,
  getIVDocumentBySlug,
  listIVDocuments,
  updateIVDocumentBySlug,
} from "./commons";
import { MAX_COMMONS_UPLOAD_BYTES } from "./commons-storage";
import { access, optionalWebAddress } from "./parsers";
import { type IVVariables, ivError, viewerSummary } from "./route-helpers";

const DOCUMENT_FIELDS = {
  docType: oneOf(IV_DOCUMENT_TYPES),
  markdownContent: text,
  externalUrl: optionalWebAddress,
  access,
  taggedEntityIds: listOf(uuid),
  eventId: nullable(uuid),
};
const title = line();
const parseDocumentCreate = objectParser({ title }, DOCUMENT_FIELDS);
const parseDocumentUpdate = objectParser({}, { title, ...DOCUMENT_FIELDS });

export const commonsRoutes = new Hono<{ Variables: IVVariables }>()
  .get("/", async (c) => {
    const viewer = c.get("ivViewer");
    const q = c.req.query("q");
    const docTypeParam = c.req.query("docType");
    const entityIdParam = c.req.query("entityId");

    const docType: IVDocumentType | undefined = isOneOf(IV_DOCUMENT_TYPES, docTypeParam) ? docTypeParam : undefined;
    const entityId = entityIdParam && isUuid(entityIdParam) ? entityIdParam : undefined;

    const documents = await listIVDocuments({ viewer, query: q, docType, entityId });
    return c.json({
      viewer: viewerSummary(viewer),
      documents,
    });
  })
  .post("/", jsonBody(parseDocumentCreate), async (c) => {
    const viewer = c.get("ivViewer");
    const result = await createIVDocument(viewer, c.req.valid("json"));
    if ("error" in result) return ivError(c, result);
    return c.json({ document: result.document }, 201);
  })
  .get("/:slug", async (c) => {
    const viewer = c.get("ivViewer");
    const result = await getIVDocumentBySlug(viewer, c.req.param("slug"));
    if ("error" in result) return ivError(c, result);
    return c.json({ document: result.document });
  })
  .patch("/:slug", jsonBody(parseDocumentUpdate), async (c) => {
    const viewer = c.get("ivViewer");
    const result = await updateIVDocumentBySlug(viewer, c.req.param("slug"), c.req.valid("json"));
    if ("error" in result) return ivError(c, result);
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

    const viewer = c.get("ivViewer");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await attachIVDocumentFile(viewer, c.req.param("slug"), {
      name: file.name || "artifact",
      type: file.type || "application/octet-stream",
      bytes,
    });
    if ("error" in result) return ivError(c, result);
    return c.json({ document: result.document });
  })
  .get("/:slug/export.md", async (c) => {
    const viewer = c.get("ivViewer");
    const result = await exportIVDocumentMarkdown(viewer, c.req.param("slug"));
    if ("error" in result) return ivError(c, result);
    return c.body(result.markdown, 200, {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${result.filename}"`,
    });
  });
