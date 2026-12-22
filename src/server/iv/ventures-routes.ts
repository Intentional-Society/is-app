import { Hono } from "hono";
import { validator } from "hono/validator";

import { type AccessInput, parseAccessInput } from "@/lib/access";
import {
  IV_AFFILIATIONS,
  IV_ENTITY_STAGES,
  type IVAffiliation,
  type IVEntityMetadata,
  type IVEntityStage,
} from "@/lib/iv/types";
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

const isHttpUrl = (value: string): boolean => /^https?:\/\/\S+$/i.test(value.trim());

type CreateVentureBody = {
  title: string;
  subtitleOrThesis?: string | null;
  bodyMarkdown?: string;
  stage?: IVEntityStage;
  affiliation?: IVAffiliation;
  access?: AccessInput;
  themeColor?: string | null;
  coHostIds?: string[];
  widgets?: IVWidgetInstance[];
  metadata?: IVEntityMetadata;
};

function parseVentureMetadata(raw: unknown): Parsed<IVEntityMetadata> {
  const metaObj = asObject(raw);
  if (!metaObj) return { error: "metadata must be an object" };

  const metadata: IVEntityMetadata = {};

  if (metaObj.fundingGoal !== undefined) {
    if (metaObj.fundingGoal !== null) {
      if (typeof metaObj.fundingGoal !== "number" || !Number.isFinite(metaObj.fundingGoal) || metaObj.fundingGoal < 0) {
        return { error: "metadata.fundingGoal must be a non-negative number or null" };
      }
      metadata.fundingGoal = metaObj.fundingGoal;
    } else {
      metadata.fundingGoal = null;
    }
  }

  if (metaObj.revenueGenerating !== undefined) {
    if (typeof metaObj.revenueGenerating !== "boolean") {
      return { error: "metadata.revenueGenerating must be a boolean" };
    }
    metadata.revenueGenerating = metaObj.revenueGenerating;
  }

  if (metaObj.externalLinks !== undefined) {
    if (!Array.isArray(metaObj.externalLinks)) {
      return { error: "metadata.externalLinks must be an array" };
    }
    const links: Array<{ label: string; url: string }> = [];
    for (const item of metaObj.externalLinks) {
      const linkObj = asObject(item);
      if (!linkObj || typeof linkObj.label !== "string" || typeof linkObj.url !== "string") {
        return { error: "metadata.externalLinks items must have string label and url" };
      }
      const label = linkObj.label.trim();
      const url = linkObj.url.trim();
      if (!label || !url || !isHttpUrl(url)) {
        return { error: "metadata.externalLinks items must have a non-empty label and valid http(s) url" };
      }
      links.push({ label, url });
    }
    metadata.externalLinks = links;
  }

  return metadata;
}

function parseVentureCreate(body: unknown): Parsed<CreateVentureBody> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;

  if (typeof obj.title !== "string" || obj.title.trim() === "") {
    return { error: "title must be a non-empty string" };
  }
  if (obj.title.trim().length > 140) {
    return { error: "title must be 140 characters or fewer" };
  }

  const out: CreateVentureBody = { title: obj.title };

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

  if (obj.affiliation !== undefined) {
    if (!isOneOf(IV_AFFILIATIONS, obj.affiliation)) return { error: "invalid affiliation" };
    out.affiliation = obj.affiliation;
  }

  if (obj.access !== undefined) {
    const access = parseAccessInput(obj.access);
    if (!access) return { error: "invalid access" };
    out.access = access;
  }

  if (obj.themeColor !== undefined) {
    if (obj.themeColor !== null && typeof obj.themeColor !== "string") {
      return { error: "themeColor must be string or null" };
    }
    out.themeColor = obj.themeColor;
  }

  if (obj.coHostIds !== undefined) {
    if (!Array.isArray(obj.coHostIds) || !obj.coHostIds.every((id) => isUuid(id))) {
      return { error: "coHostIds must be an array of UUIDs" };
    }
    out.coHostIds = obj.coHostIds;
  }

  if (obj.widgets !== undefined) {
    const parsedWidgets = sanitizeWidgets(obj.widgets);
    if (!parsedWidgets) return { error: "invalid widgets array" };
    out.widgets = parsedWidgets;
  }

  if (obj.metadata !== undefined) {
    const parsedMeta = parseVentureMetadata(obj.metadata);
    if ("error" in parsedMeta) return parsedMeta;
    out.metadata = parsedMeta;
  }

  return out;
}

export const venturesRoutes = new Hono<{ Variables: ApiVariables }>().post(
  "/",
  jsonBody(parseVentureCreate),
  async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const input = c.req.valid("json");

    const result = await createIVEntity(viewer, {
      entityType: "venture",
      ...input,
    });

    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "invalid_input" ? 400 : 404;
      return c.json({ error: result.error }, status);
    }

    return c.json({ entity: result.entity }, 201);
  },
);
