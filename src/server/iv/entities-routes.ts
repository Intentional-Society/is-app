import { Hono } from "hono";
import { validator } from "hono/validator";

import { parseAccessInput } from "@/lib/access";
import {
  IV_AFFILIATIONS,
  IV_ENTITY_STAGES,
  IV_ENTITY_TYPES,
  IV_MEMBER_ROLES,
  IV_RELATION_STATUSES,
  IV_RELATION_TYPES,
  type IVAffiliation,
  type IVEntityMetadata,
  type IVEntityStage,
  type IVEntityType,
  type IVMemberRole,
  type IVRelationStatus,
  type IVRelationType,
} from "@/lib/iv/types";

import { type ApiVariables, isUuid } from "../auth-middleware";
import { asObject, NOT_AN_OBJECT, type Parsed } from "../parse";
import { resolveIVProgram, resolveIVViewer } from "./access";
import {
  createIVEntityRelation,
  getIVEntityBySlug,
  listIVEntities,
  listIVEntityVersions,
  removeIVEntityMember,
  restoreIVEntityVersion,
  sanitizeWidgets,
  type UpdateIVEntityInput,
  updateIVEntityBySlug,
  updateIVEntityRelation,
  upsertIVEntityMember,
} from "./entities";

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

function parseEntityUpdate(body: unknown): Parsed<UpdateIVEntityInput> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const out: UpdateIVEntityInput = {};
  if (obj.title !== undefined) {
    if (typeof obj.title !== "string" || obj.title.trim() === "") return { error: "title must be a non-empty string" };
    out.title = obj.title;
  }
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
  if (obj.widgets !== undefined) {
    const parsedWidgets = sanitizeWidgets(obj.widgets);
    if (!parsedWidgets) return { error: "invalid widgets array" };
    out.widgets = parsedWidgets;
  }
  if (obj.metadata !== undefined) {
    const metaObj = asObject(obj.metadata);
    if (!metaObj) return { error: "metadata must be an object" };
    out.metadata = metaObj as IVEntityMetadata;
  }
  return out;
}

function parseMemberUpsert(body: unknown): Parsed<{ profileId: string; role: IVMemberRole }> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (!isUuid(obj.profileId)) return { error: "profileId must be a UUID" };
  if (!isOneOf(IV_MEMBER_ROLES, obj.role)) return { error: "invalid role" };
  return { profileId: obj.profileId, role: obj.role };
}

function parseRelationCreate(body: unknown): Parsed<{
  targetEntityId: string;
  relationType: IVRelationType;
  amount?: string | null;
  status?: IVRelationStatus;
  notes?: string | null;
}> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (!isUuid(obj.targetEntityId)) return { error: "targetEntityId must be a UUID" };
  if (!isOneOf(IV_RELATION_TYPES, obj.relationType)) return { error: "invalid relationType" };
  if (obj.amount !== undefined && obj.amount !== null && typeof obj.amount !== "string") {
    return { error: "amount must be string or null" };
  }
  if (obj.status !== undefined && !isOneOf(IV_RELATION_STATUSES, obj.status)) {
    return { error: "invalid status" };
  }
  if (obj.notes !== undefined && obj.notes !== null && typeof obj.notes !== "string") {
    return { error: "notes must be string or null" };
  }
  return {
    targetEntityId: obj.targetEntityId,
    relationType: obj.relationType,
    amount: obj.amount as string | null | undefined,
    status: obj.status as IVRelationStatus | undefined,
    notes: obj.notes as string | null | undefined,
  };
}

function parseRelationUpdate(body: unknown): Parsed<{
  relationType?: IVRelationType;
  status?: IVRelationStatus;
  amount?: string | null;
  notes?: string | null;
}> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  const out: {
    relationType?: IVRelationType;
    status?: IVRelationStatus;
    amount?: string | null;
    notes?: string | null;
  } = {};
  if (obj.relationType !== undefined) {
    if (!isOneOf(IV_RELATION_TYPES, obj.relationType)) return { error: "invalid relationType" };
    out.relationType = obj.relationType;
  }
  if (obj.status !== undefined) {
    if (!isOneOf(IV_RELATION_STATUSES, obj.status)) return { error: "invalid status" };
    out.status = obj.status;
  }
  if (obj.amount !== undefined) {
    if (obj.amount !== null && typeof obj.amount !== "string") return { error: "amount must be string or null" };
    out.amount = obj.amount;
  }
  if (obj.notes !== undefined) {
    if (obj.notes !== null && typeof obj.notes !== "string") return { error: "notes must be string or null" };
    out.notes = obj.notes;
  }
  return out;
}

export const entitiesRoutes = new Hono<{ Variables: ApiVariables }>()
  .get("/", async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const typeParam = c.req.query("type");
    const stageParam = c.req.query("stage");
    const affiliationParam = c.req.query("affiliation");

    const entityType: IVEntityType | undefined = isOneOf(IV_ENTITY_TYPES, typeParam) ? typeParam : undefined;
    const stage: IVEntityStage | undefined = isOneOf(IV_ENTITY_STAGES, stageParam) ? stageParam : undefined;
    const affiliation: IVAffiliation | undefined = isOneOf(IV_AFFILIATIONS, affiliationParam)
      ? affiliationParam
      : undefined;

    const entities = await listIVEntities({ viewer, entityType, stage, affiliation });
    return c.json({
      viewer: { tier: viewer.tier, isParticipant: viewer.isParticipant, isIVAdmin: viewer.isIVAdmin },
      entities,
    });
  })
  .get("/:slug", async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await getIVEntityBySlug(viewer, c.req.param("slug"));
    if ("error" in result) return c.json({ error: "not_found" as const }, 404);
    return c.json({
      viewer: { tier: viewer.tier, isParticipant: viewer.isParticipant, isIVAdmin: viewer.isIVAdmin },
      entity: result.entity,
    });
  })
  .patch("/:slug", jsonBody(parseEntityUpdate), async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await updateIVEntityBySlug(viewer, c.req.param("slug"), c.req.valid("json"));
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "invalid_input" ? 400 : 404;
      return c.json({ error: result.error }, status);
    }
    return c.json({ entity: result.entity });
  })
  .get("/:slug/versions", async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await listIVEntityVersions(viewer, c.req.param("slug"));
    if ("error" in result) return c.json({ error: "not_found" as const }, 404);
    return c.json({ versions: result.versions });
  })
  .post("/:slug/versions/:versionId/restore", async (c) => {
    const versionId = c.req.param("versionId");
    if (!isUuid(versionId)) return c.json({ error: "versionId must be a UUID" }, 400);
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await restoreIVEntityVersion(viewer, c.req.param("slug"), versionId);
    if ("error" in result) {
      return c.json({ error: result.error }, result.error === "forbidden" ? 403 : 404);
    }
    return c.json({ entity: result.entity });
  })
  .post("/:slug/members", jsonBody(parseMemberUpsert), async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await upsertIVEntityMember(viewer, c.req.param("slug"), c.req.valid("json"));
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "invalid_input" ? 400 : 404;
      return c.json({ error: result.error }, status);
    }
    return c.json({ ok: true });
  })
  .delete("/:slug/members/:profileId", async (c) => {
    const profileId = c.req.param("profileId");
    if (!isUuid(profileId)) return c.json({ error: "profileId must be a UUID" }, 400);
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await removeIVEntityMember(viewer, c.req.param("slug"), profileId);
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "last_owner" ? 409 : 404;
      return c.json({ error: result.error }, status);
    }
    return c.json({ ok: true });
  })
  .post("/:slug/relations", jsonBody(parseRelationCreate), async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await createIVEntityRelation(viewer, c.req.param("slug"), c.req.valid("json"));
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "invalid_input" ? 400 : 404;
      return c.json({ error: result.error }, status);
    }
    return c.json({ id: result.id }, 201);
  })
  .patch("/:slug/relations/:relationId", jsonBody(parseRelationUpdate), async (c) => {
    const relationId = c.req.param("relationId");
    if (!isUuid(relationId)) return c.json({ error: "relationId must be a UUID" }, 400);
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await updateIVEntityRelation(viewer, c.req.param("slug"), relationId, c.req.valid("json"));
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "invalid_input" ? 400 : 404;
      return c.json({ error: result.error }, status);
    }
    return c.json({ ok: true });
  });
