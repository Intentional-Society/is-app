import { Hono } from "hono";

import { isOneOf, isUuid } from "@/lib/guards";
import {
  IV_AFFILIATIONS,
  IV_ENTITY_STAGES,
  IV_ENTITY_TYPES,
  IV_MEMBER_ROLES,
  IV_RELATION_STATUSES,
  IV_RELATION_TYPES,
  type IVAffiliation,
  type IVEntityStage,
  type IVEntityType,
} from "@/lib/iv/types";

import { jsonBody } from "../http";
import { nullable, objectParser, oneOf, text, uuid } from "../parse";
import {
  createIVEntity,
  createIVEntityRelation,
  getIVEntityBySlug,
  listIVEntities,
  listIVEntityVersions,
  removeIVEntityMember,
  restoreIVEntityVersion,
  updateIVEntityBySlug,
  updateIVEntityRelation,
  upsertIVEntityMember,
} from "./entities";
import { amount, parseEntityCreate, parseEntityUpdate } from "./parsers";
import { type IVVariables, ivError, viewerSummary } from "./route-helpers";

const parseMemberUpsert = objectParser({ profileId: uuid, role: oneOf(IV_MEMBER_ROLES) }, {});

const RELATION_FIELDS = { amount: nullable(amount), notes: nullable(text) };
const relationType = oneOf(IV_RELATION_TYPES);
// The type decides a new relation's status: only the fund's side approves one.
const parseRelationCreate = objectParser({ targetEntityId: uuid, relationType }, RELATION_FIELDS);
const parseRelationUpdate = objectParser({}, { relationType, status: oneOf(IV_RELATION_STATUSES), ...RELATION_FIELDS });

// POST creates a fund or a venture. Everything after that is under /entities.
export const createEntityRoute = <T extends "fund" | "venture">(entityType: T) =>
  new Hono<{ Variables: IVVariables }>().post("/", jsonBody(parseEntityCreate), async (c) => {
    const result = await createIVEntity(c.get("ivViewer"), { ...c.req.valid("json"), entityType });
    if ("error" in result) return ivError(c, result);
    return c.json({ entity: result.entity }, 201);
  });

export const entitiesRoutes = new Hono<{ Variables: IVVariables }>()
  .get("/", async (c) => {
    const viewer = c.get("ivViewer");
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
      viewer: viewerSummary(viewer),
      entities,
    });
  })
  .get("/:slug", async (c) => {
    const viewer = c.get("ivViewer");
    const result = await getIVEntityBySlug(viewer, c.req.param("slug"));
    if ("error" in result) return ivError(c, result);
    return c.json({
      viewer: viewerSummary(viewer),
      entity: result.entity,
    });
  })
  .patch("/:slug", jsonBody(parseEntityUpdate), async (c) => {
    const viewer = c.get("ivViewer");
    const result = await updateIVEntityBySlug(viewer, c.req.param("slug"), c.req.valid("json"));
    if ("error" in result) return ivError(c, result);
    return c.json({ entity: result.entity });
  })
  .get("/:slug/versions", async (c) => {
    const viewer = c.get("ivViewer");
    const result = await listIVEntityVersions(viewer, c.req.param("slug"));
    if ("error" in result) return ivError(c, result);
    return c.json({ versions: result.versions });
  })
  .post("/:slug/versions/:versionId/restore", async (c) => {
    const versionId = c.req.param("versionId");
    if (!isUuid(versionId)) return c.json({ error: "versionId must be a UUID" }, 400);
    const viewer = c.get("ivViewer");
    const result = await restoreIVEntityVersion(viewer, c.req.param("slug"), versionId);
    if ("error" in result) return ivError(c, result);
    return c.json({ entity: result.entity });
  })
  .post("/:slug/members", jsonBody(parseMemberUpsert), async (c) => {
    const viewer = c.get("ivViewer");
    const result = await upsertIVEntityMember(viewer, c.req.param("slug"), c.req.valid("json"));
    if ("error" in result) return ivError(c, result);
    return c.json({ ok: true });
  })
  .delete("/:slug/members/:profileId", async (c) => {
    const profileId = c.req.param("profileId");
    if (!isUuid(profileId)) return c.json({ error: "profileId must be a UUID" }, 400);
    const viewer = c.get("ivViewer");
    const result = await removeIVEntityMember(viewer, c.req.param("slug"), profileId);
    if ("error" in result) return ivError(c, result);
    return c.json({ ok: true });
  })
  .post("/:slug/relations", jsonBody(parseRelationCreate), async (c) => {
    const viewer = c.get("ivViewer");
    const result = await createIVEntityRelation(viewer, c.req.param("slug"), c.req.valid("json"));
    if ("error" in result) return ivError(c, result);
    return c.json({ id: result.id }, 201);
  })
  .patch("/:slug/relations/:relationId", jsonBody(parseRelationUpdate), async (c) => {
    const relationId = c.req.param("relationId");
    if (!isUuid(relationId)) return c.json({ error: "relationId must be a UUID" }, 400);
    const viewer = c.get("ivViewer");
    const result = await updateIVEntityRelation(viewer, c.req.param("slug"), relationId, c.req.valid("json"));
    if ("error" in result) return ivError(c, result);
    return c.json({ ok: true });
  });
