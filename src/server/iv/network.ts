import { and, asc, eq, inArray, isNull } from "drizzle-orm";

import type { IVEntityStage, IVEntityType, IVNetworkGraph } from "@/lib/iv/types";

import { db } from "../db";
import { confirmedEdges, hiddenProfileIds, loadNodes } from "../relations-personal";
import { profilePrograms } from "../schema";
import { canViewEntity, listUserEntityMemberships, type ResolvedIVViewer } from "./access";
import { ivEntities, ivEntityMembers } from "./schema";

export async function getIVNetworkGraph(viewer: ResolvedIVViewer, entityId?: string): Promise<IVNetworkGraph> {
  if (!viewer.programId || !viewer.userId) {
    return {
      viewerId: viewer.userId ?? "",
      rootId: viewer.userId ?? "",
      nodes: [],
      edges: [],
      entities: [],
    };
  }

  const [participantRows, memberEntityIds, allEntities] = await Promise.all([
    db
      .select({ profileId: profilePrograms.profileId })
      .from(profilePrograms)
      .where(and(eq(profilePrograms.programId, viewer.programId), isNull(profilePrograms.leftAt))),
    listUserEntityMemberships(viewer.userId),
    db
      .select({
        id: ivEntities.id,
        entityType: ivEntities.entityType,
        slug: ivEntities.slug,
        title: ivEntities.title,
        stage: ivEntities.stage,
        visibility: ivEntities.visibility,
        createdBy: ivEntities.createdBy,
      })
      .from(ivEntities)
      .where(and(eq(ivEntities.programId, viewer.programId), isNull(ivEntities.archivedAt)))
      .orderBy(asc(ivEntities.title)),
  ]);

  const visibleEntities = allEntities.filter((e) =>
    canViewEntity({
      visibility: e.visibility,
      entityId: e.id,
      createdBy: e.createdBy,
      viewer,
      memberEntityIds,
    }),
  );

  const entityMemberRows =
    visibleEntities.length > 0
      ? await db
          .select({
            entityId: ivEntityMembers.entityId,
            profileId: ivEntityMembers.profileId,
          })
          .from(ivEntityMembers)
          .where(
            inArray(
              ivEntityMembers.entityId,
              visibleEntities.map((e) => e.id),
            ),
          )
      : [];

  const entityMemberMap = new Map<string, string[]>();
  for (const row of entityMemberRows) {
    const list = entityMemberMap.get(row.entityId);
    if (list) {
      if (!list.includes(row.profileId)) list.push(row.profileId);
    } else {
      entityMemberMap.set(row.entityId, [row.profileId]);
    }
  }

  const candidateIds = new Set<string>([
    ...participantRows.map((r) => r.profileId),
    ...entityMemberRows.map((r) => r.profileId),
  ]);
  const hidden = await hiddenProfileIds([...candidateIds]);

  const entities = visibleEntities.map((e) => {
    const memberIds = (entityMemberMap.get(e.id) ?? []).filter((id) => !hidden.has(id));
    return {
      id: e.id,
      entityType: e.entityType as IVEntityType,
      slug: e.slug,
      title: e.title,
      stage: e.stage as IVEntityStage,
      memberCount: memberIds.length,
      memberIds,
    };
  });

  let targetNodeIds: Set<string>;
  if (entityId) {
    const targetEntity = entities.find((e) => e.id === entityId);
    targetNodeIds = targetEntity ? new Set(targetEntity.memberIds) : new Set();
  } else {
    targetNodeIds = new Set([...candidateIds].filter((id) => !hidden.has(id)));
  }

  const [nodes, allEdges] = await Promise.all([
    targetNodeIds.size > 0 ? loadNodes(targetNodeIds) : Promise.resolve([]),
    targetNodeIds.size > 1 ? confirmedEdges() : Promise.resolve([]),
  ]);

  const edges = allEdges
    .filter((e) => targetNodeIds.has(e.relatorId) && targetNodeIds.has(e.relateeId))
    .map(({ relatorId, relateeId, value }) => ({ relatorId, relateeId, value }));

  const rootId = targetNodeIds.has(viewer.userId) ? viewer.userId : (nodes[0]?.id ?? viewer.userId);

  return {
    viewerId: viewer.userId,
    rootId,
    nodes,
    edges,
    entities,
  };
}
