import { Hono } from "hono";
import { validator } from "hono/validator";

import { type AccessInput, parseAccessInput } from "@/lib/access";
import { IV_ENTITY_STAGES, type IVEntityStage, type IVFundMetadata } from "@/lib/iv/types";
import type { IVWidgetInstance } from "@/lib/iv/widgets";

import { type ApiVariables, isUuid } from "../auth-middleware";
import { asObject, NOT_AN_OBJECT, type Parsed } from "../parse";
import { resolveIVProgram, resolveIVViewer } from "./access";
import { createIVEntity, sanitizeWidgets } from "./entities";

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

type CreateFundBody = {
  title: string;
  subtitleOrThesis?: string | null;
  bodyMarkdown?: string;
  stage?: IVEntityStage;
  access?: AccessInput;
  coHostIds?: string[];
  widgets?: IVWidgetInstance[];
  metadata?: IVFundMetadata;
};

function parseFundMetadata(raw: unknown): Parsed<IVFundMetadata> {
  const obj = asObject(raw);
  if (!obj) return { error: "metadata must be an object" };
  const out: IVFundMetadata = {};

  if (obj.currency !== undefined) {
    if (typeof obj.currency !== "string" || obj.currency.trim() === "") {
      return { error: "metadata.currency must be a non-empty string" };
    }
    out.currency = obj.currency.trim().toUpperCase();
  }

  if (obj.totalCommitted !== undefined) {
    if (typeof obj.totalCommitted !== "number" || !Number.isFinite(obj.totalCommitted) || obj.totalCommitted < 0) {
      return { error: "metadata.totalCommitted must be a non-negative number" };
    }
    out.totalCommitted = obj.totalCommitted;
  }

  if (obj.applicationLink !== undefined) {
    if (obj.applicationLink !== null && typeof obj.applicationLink !== "string") {
      return { error: "metadata.applicationLink must be string or null" };
    }
    out.applicationLink = obj.applicationLink ? obj.applicationLink.trim() || null : null;
  }

  if (obj.applicationInstructions !== undefined) {
    if (obj.applicationInstructions !== null && typeof obj.applicationInstructions !== "string") {
      return { error: "metadata.applicationInstructions must be string or null" };
    }
    out.applicationInstructions = obj.applicationInstructions ? obj.applicationInstructions.trim() || null : null;
  }

  return out;
}

function parseCreateFund(body: unknown): Parsed<CreateFundBody> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;

  if (typeof obj.title !== "string" || obj.title.trim() === "") {
    return { error: "title must be a non-empty string" };
  }
  if (obj.title.trim().length > 140) {
    return { error: "title must be 140 characters or fewer" };
  }

  const out: CreateFundBody = { title: obj.title.trim() };

  if (obj.subtitleOrThesis !== undefined) {
    if (obj.subtitleOrThesis !== null && typeof obj.subtitleOrThesis !== "string") {
      return { error: "subtitleOrThesis must be string or null" };
    }
    out.subtitleOrThesis = obj.subtitleOrThesis;
  }

  if (obj.bodyMarkdown !== undefined) {
    if (typeof obj.bodyMarkdown !== "string") return { error: "bodyMarkdown must be a string" };
    out.bodyMarkdown = obj.bodyMarkdown;
  }

  if (obj.stage !== undefined) {
    if (!isOneOf(IV_ENTITY_STAGES, obj.stage)) return { error: "invalid stage" };
    out.stage = obj.stage;
  }

  if (obj.access !== undefined) {
    const access = parseAccessInput(obj.access);
    if (!access) return { error: "invalid access" };
    out.access = access;
  }

  if (obj.coHostIds !== undefined) {
    if (!Array.isArray(obj.coHostIds) || !obj.coHostIds.every(isUuid)) {
      return { error: "coHostIds must be an array of UUIDs" };
    }
    out.coHostIds = obj.coHostIds;
  }

  if (obj.widgets !== undefined) {
    const widgets = sanitizeWidgets(obj.widgets);
    if (!widgets) return { error: "invalid widgets array" };
    out.widgets = widgets;
  }

  if (obj.metadata !== undefined) {
    const meta = parseFundMetadata(obj.metadata);
    if ("error" in meta) return meta;
    out.metadata = meta;
  }

  return out;
}

export const fundsRoutes = new Hono<{ Variables: ApiVariables }>().post("/", jsonBody(parseCreateFund), async (c) => {
  const program = await resolveIVProgram();
  const viewer = await resolveIVViewer(program, c.get("user"));
  const input = c.req.valid("json");

  const result = await createIVEntity(viewer, {
    entityType: "fund",
    title: input.title,
    subtitleOrThesis: input.subtitleOrThesis,
    bodyMarkdown: input.bodyMarkdown,
    stage: input.stage,
    access: input.access,
    coHostIds: input.coHostIds,
    widgets: input.widgets,
    metadata: input.metadata,
  });

  if ("error" in result) {
    return c.json({ error: result.error }, result.error === "forbidden" ? 403 : 400);
  }

  return c.json({ entity: result.entity }, 201);
});
