import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { validator } from "hono/validator";

import { IV_COMMENT_TARGETS, type IVCommentItem, type IVCommentTargetType } from "@/lib/iv/types";

import { type ApiVariables, isUuid } from "../auth-middleware";
import { attachAvatarUrls } from "../avatars";
import { db } from "../db";
import { asObject, NOT_AN_OBJECT, type Parsed } from "../parse";
import { profiles } from "../schema";
import {
  canViewDocument,
  canViewEntity,
  listUserEntityMemberships,
  type ResolvedIVViewer,
  resolveIVProgram,
  resolveIVViewer,
} from "./access";
import { ivComments, ivDecisions, ivDocuments, ivEntities, ivSessions } from "./schema";

const JSON_MEDIA_TYPE = /^application\/([\w.-]+\+)?json$/i;
const MAX_COMMENT_LENGTH = 4000;

const jsonBody = <T extends object>(parse: (body: unknown) => Parsed<T>) =>
  validator("json", (body, c) => {
    const mediaType = c.req.header("content-type")?.split(";")[0].trim() ?? "";
    if (!JSON_MEDIA_TYPE.test(mediaType)) return c.json({ error: "Content-Type must be application/json" }, 400);
    const parsed = parse(body);
    if ("error" in parsed) return c.json({ error: (parsed as { error: string }).error }, 400);
    return parsed;
  });

const isTargetType = (v: unknown): v is IVCommentTargetType =>
  typeof v === "string" && (IV_COMMENT_TARGETS as readonly string[]).includes(v);

async function canAccessCommentTarget(
  viewer: ResolvedIVViewer,
  targetType: IVCommentTargetType,
  targetId: string,
): Promise<boolean> {
  if (!viewer.programId) return false;
  const memberEntityIds = await listUserEntityMemberships(viewer.userId);

  if (targetType === "entity") {
    const [row] = await db
      .select()
      .from(ivEntities)
      .where(
        and(eq(ivEntities.id, targetId), eq(ivEntities.programId, viewer.programId), isNull(ivEntities.archivedAt)),
      );
    if (!row) return false;
    return canViewEntity({
      visibility: row.visibility,
      entityId: row.id,
      createdBy: row.createdBy,
      viewer,
      memberEntityIds,
    });
  }

  if (targetType === "session") {
    const [row] = await db
      .select()
      .from(ivSessions)
      .where(and(eq(ivSessions.id, targetId), eq(ivSessions.programId, viewer.programId)));
    if (!row) return false;
    return canViewDocument({
      visibility: row.visibility,
      allowedEntityIds: [],
      uploadedBy: row.hostId,
      viewer,
      memberEntityIds,
    });
  }

  if (targetType === "document") {
    const [row] = await db
      .select()
      .from(ivDocuments)
      .where(and(eq(ivDocuments.id, targetId), eq(ivDocuments.programId, viewer.programId)));
    if (!row) return false;
    return canViewDocument({
      visibility: row.visibility,
      allowedEntityIds: row.allowedEntityIds,
      uploadedBy: row.uploadedBy,
      viewer,
      memberEntityIds,
    });
  }

  const [row] = await db
    .select()
    .from(ivDecisions)
    .where(and(eq(ivDecisions.id, targetId), eq(ivDecisions.programId, viewer.programId)));
  if (!row) return false;
  return canViewDocument({
    visibility: row.visibility,
    allowedEntityIds: [],
    uploadedBy: row.createdBy,
    viewer,
    memberEntityIds,
  });
}

function parseCreateComment(body: unknown): Parsed<{
  targetType: IVCommentTargetType;
  targetId: string;
  parentCommentId?: string | null;
  body: string;
}> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (!isTargetType(obj.targetType)) return { error: "invalid targetType" };
  if (!isUuid(obj.targetId)) return { error: "targetId must be a UUID" };
  if (obj.parentCommentId !== undefined && obj.parentCommentId !== null && !isUuid(obj.parentCommentId)) {
    return { error: "parentCommentId must be a UUID or null" };
  }
  if (typeof obj.body !== "string") return { error: "body must be a string" };
  const trimmed = obj.body.trim();
  if (!trimmed || trimmed.length > MAX_COMMENT_LENGTH) {
    return { error: `body must be 1–${MAX_COMMENT_LENGTH} characters` };
  }
  return {
    targetType: obj.targetType,
    targetId: obj.targetId,
    parentCommentId: (obj.parentCommentId as string | null | undefined) ?? null,
    body: trimmed,
  };
}

export const commentsRoutes = new Hono<{ Variables: ApiVariables }>()
  .get("/", async (c) => {
    const targetTypeParam = c.req.query("targetType");
    const targetIdParam = c.req.query("targetId");
    if (!isTargetType(targetTypeParam) || !isUuid(targetIdParam)) {
      return c.json({ error: "targetType and valid targetId are required" }, 400);
    }

    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    if (!(await canAccessCommentTarget(viewer, targetTypeParam, targetIdParam))) {
      return c.json({ error: "not_found" as const }, 404);
    }
    if (!viewer.programId) return c.json({ comments: [] as IVCommentItem[], canComment: false });

    const rows = await db
      .select({
        id: ivComments.id,
        targetType: ivComments.targetType,
        targetId: ivComments.targetId,
        parentCommentId: ivComments.parentCommentId,
        body: ivComments.body,
        createdAt: ivComments.createdAt,
        authorId: profiles.id,
        authorDisplayName: profiles.displayName,
        authorSlug: profiles.slug,
        avatarPath: profiles.avatarPath,
        hidden: profiles.hidden,
        deactivatedAt: profiles.deactivatedAt,
      })
      .from(ivComments)
      .innerJoin(profiles, eq(profiles.id, ivComments.authorId))
      .where(
        and(
          eq(ivComments.programId, viewer.programId),
          eq(ivComments.targetType, targetTypeParam),
          eq(ivComments.targetId, targetIdParam),
          isNull(ivComments.archivedAt),
        ),
      )
      .orderBy(asc(ivComments.createdAt))
      .limit(200);

    const visibleRows = viewer.isIVAdmin ? rows : rows.filter((r) => !r.hidden && r.deactivatedAt === null);

    const withAvatars = await attachAvatarUrls(visibleRows);
    const comments: IVCommentItem[] = withAvatars.map((r) => ({
      id: r.id,
      targetType: r.targetType as IVCommentTargetType,
      targetId: r.targetId,
      parentCommentId: r.parentCommentId,
      body: r.body,
      createdAt: r.createdAt.toISOString(),
      author: {
        id: r.authorId,
        displayName: r.authorDisplayName,
        slug: r.authorSlug,
        avatarUrl: r.avatarUrl,
      },
      canDelete: viewer.isIVAdmin || (viewer.userId !== null && r.authorId === viewer.userId),
    }));

    return c.json({
      comments,
      canComment: viewer.isParticipant || viewer.isIVAdmin,
    });
  })
  .post("/", jsonBody(parseCreateComment), async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    if (!viewer.isParticipant && !viewer.isIVAdmin) {
      return c.json({ error: "not_participant" as const }, 403);
    }
    if (!viewer.programId || !viewer.userId) {
      return c.json({ error: "not_found" as const }, 404);
    }

    const data = c.req.valid("json");
    if (!(await canAccessCommentTarget(viewer, data.targetType, data.targetId))) {
      return c.json({ error: "not_found" as const }, 404);
    }

    if (data.parentCommentId) {
      const [parent] = await db
        .select({ id: ivComments.id })
        .from(ivComments)
        .where(
          and(
            eq(ivComments.id, data.parentCommentId),
            eq(ivComments.targetType, data.targetType),
            eq(ivComments.targetId, data.targetId),
            isNull(ivComments.archivedAt),
          ),
        );
      if (!parent) return c.json({ error: "parent comment not found" }, 404);
    }

    const [created] = await db
      .insert(ivComments)
      .values({
        programId: viewer.programId,
        targetType: data.targetType,
        targetId: data.targetId,
        parentCommentId: data.parentCommentId ?? null,
        authorId: viewer.userId,
        body: data.body,
      })
      .returning({ id: ivComments.id });

    return c.json({ id: created.id }, 201);
  })
  .delete("/:id", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "id must be a UUID" }, 400);

    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    if (!viewer.programId || !viewer.userId) return c.json({ error: "not_found" as const }, 404);

    const [existing] = await db
      .select()
      .from(ivComments)
      .where(and(eq(ivComments.id, id), eq(ivComments.programId, viewer.programId), isNull(ivComments.archivedAt)));
    if (!existing) return c.json({ error: "not_found" as const }, 404);

    if (!viewer.isIVAdmin && existing.authorId !== viewer.userId) {
      return c.json({ error: "forbidden" as const }, 403);
    }

    await db.update(ivComments).set({ archivedAt: sql`now()` }).where(eq(ivComments.id, existing.id));
    return c.json({ ok: true });
  });
