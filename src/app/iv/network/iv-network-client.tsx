"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Controls } from "@xyflow/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { ivPortalKey } from "@/app/iv/query-keys";
import { WebGraphCanvas, type WebGraphCanvasSubgraph } from "@/app/myweb/web-graph-canvas";
import { computeNeighborNormalization, NEIGHBOR_GAP_BASE, type Normalize } from "@/app/myweb/web-graph-layout";
import { edgeId } from "@/app/myweb/web-graph-selection";
import { Avatar } from "@/components/avatar";
import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api";
import type { IVNetworkGraph } from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";
import { cn } from "@/lib/utils";

const networkNormalize: Normalize = (points) => computeNeighborNormalization(points, 0.9 * NEIGHBOR_GAP_BASE);

function entityHref(entityType: string, slug: string): `/iv/funds/${string}` | `/iv/ventures/${string}` {
  return entityType === "fund" ? `/iv/funds/${slug}` : `/iv/ventures/${slug}`;
}

export function IVNetworkClient({ initialData }: { initialData: IVNetworkGraph }) {
  const router = useRouter();
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  const { data, isPending, isError } = useQuery({
    queryKey: [...ivPortalKey(), "network", selectedEntityId ?? "all"] as const,
    queryFn: async () =>
      readJson(
        await apiClient.api.iv.portal.network.$get({
          query: selectedEntityId ? { entityId: selectedEntityId } : {},
        }),
        "iv/portal/network",
      ),
    initialData: selectedEntityId === null ? initialData : undefined,
    placeholderData: keepPreviousData,
  });

  const graph = data ?? initialData;
  const focusNodeId = hoveredNodeId ?? selectedNodeId;

  const selectedEntity = useMemo(
    () => (selectedEntityId ? (graph.entities.find((e) => e.id === selectedEntityId) ?? null) : null),
    [graph.entities, selectedEntityId],
  );

  const subgraph = useMemo<WebGraphCanvasSubgraph | null>(() => {
    if (graph.nodes.length === 0) return null;
    const viewerInGraph = graph.nodes.some((n) => n.id === graph.viewerId);
    const rootId = graph.nodes.some((n) => n.id === graph.rootId) ? graph.rootId : graph.nodes[0].id;
    return {
      nodes: graph.nodes,
      edges: graph.edges,
      viewerId: graph.viewerId,
      rootId,
      pinnedNodeId: null,
      emphasizedNodeId: viewerInGraph ? graph.viewerId : rootId,
    };
  }, [graph]);

  const { litNodeIds, litEdgeIds } = useMemo(() => {
    const nodes = new Set<string>();
    const edges = new Set<string>();
    if (!focusNodeId) return { litNodeIds: nodes, litEdgeIds: edges };
    nodes.add(focusNodeId);
    for (const e of graph.edges) {
      if (e.relatorId === focusNodeId || e.relateeId === focusNodeId) {
        nodes.add(e.relatorId);
        nodes.add(e.relateeId);
        edges.add(edgeId(e.relatorId, e.relateeId));
      }
    }
    return { litNodeIds: nodes, litEdgeIds: edges };
  }, [focusNodeId, graph.edges]);

  const labeledNodeIds = useMemo(() => {
    if (graph.nodes.length <= 30) {
      return new Set(graph.nodes.map((n) => n.id));
    }
    const labels = new Set<string>(litNodeIds);
    if (subgraph) {
      labels.add(subgraph.rootId);
      if (subgraph.emphasizedNodeId) labels.add(subgraph.emphasizedNodeId);
    }
    return labels;
  }, [graph.nodes, litNodeIds, subgraph]);

  const selectedMember = useMemo(
    () => (selectedNodeId ? (graph.nodes.find((n) => n.id === selectedNodeId) ?? null) : null),
    [graph.nodes, selectedNodeId],
  );

  const memberSpaces = useMemo(() => {
    if (!selectedNodeId) return [];
    return graph.entities.filter((e) => e.memberIds.includes(selectedNodeId));
  }, [graph.entities, selectedNodeId]);

  const viewerCueNodeId = useMemo(
    () => (graph.nodes.some((n) => n.id === graph.viewerId) ? graph.viewerId : null),
    [graph.nodes, graph.viewerId],
  );

  function handleSelectEntity(nextEntityId: string | null) {
    setSelectedEntityId(nextEntityId);
    setSelectedNodeId(null);
    setHoveredNodeId(null);
  }

  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">IV Network Map</h1>
          <p className="text-sm text-muted-foreground">
            Confirmed IS Web relationships across Intentional Ventures members, Funds, and Ventures.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="iv-network-filter" className="text-xs font-medium text-muted-foreground">
            Scope
          </label>
          <select
            id="iv-network-filter"
            value={selectedEntityId ?? ""}
            onChange={(e) => handleSelectEntity(e.target.value || null)}
            className="h-8 rounded-md border border-input bg-card px-2.5 text-sm outline-none focus:border-ring"
          >
            <option value="">All IV Members</option>
            {graph.entities.map((entity) => (
              <option key={entity.id} value={entity.id}>
                {entity.title} ({entity.entityType} · {entity.memberCount})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <section className="flex flex-col gap-2">
          {isError ? (
            <div className="flex h-[520px] items-center justify-center rounded-xl border border-border bg-canvas p-6">
              <ErrorText>Couldn&apos;t load the IV network graph.</ErrorText>
            </div>
          ) : isPending && !subgraph ? (
            <div className="flex h-[520px] items-center justify-center rounded-xl border border-border bg-canvas p-6">
              <p className="text-sm text-muted-foreground">Loading network map…</p>
            </div>
          ) : !subgraph ? (
            <div className="flex h-[520px] items-center justify-center rounded-xl border border-border bg-canvas p-6">
              <p className="text-sm text-muted-foreground">
                {selectedEntity
                  ? `No members in ${selectedEntity.title} yet.`
                  : "No active IV members found to display yet."}
              </p>
            </div>
          ) : (
            <section
              className="h-[520px] w-full overflow-hidden rounded-xl border border-border bg-canvas [--xy-background-color:var(--color-canvas)]"
              aria-label={selectedEntity ? `${selectedEntity.title} network graph` : "All IV members network graph"}
            >
              <WebGraphCanvas
                key={selectedEntityId ?? "all"}
                subgraph={subgraph}
                litNodeIds={litNodeIds}
                litEdgeIds={litEdgeIds}
                dimUnlit={focusNodeId !== null}
                labeledNodeIds={labeledNodeIds}
                selectedNodeId={selectedNodeId}
                hoverNodeIds={focusNodeId ? new Set([focusNodeId]) : undefined}
                viewerCueNodeId={viewerCueNodeId}
                normalize={networkNormalize}
                onPaneClick={() => setSelectedNodeId(null)}
                onNodeMouseEnter={(_event, node) => setHoveredNodeId(node.id)}
                onNodeMouseLeave={() => setHoveredNodeId(null)}
                onNodeClick={(_event, node) => {
                  setSelectedNodeId((cur) => (cur === node.id ? null : node.id));
                }}
                onNodeDoubleClick={(_event, node) => {
                  const slug = node.data.slug ?? node.data.id;
                  router.push(`/members/${slug}`);
                }}
              >
                <Controls showInteractive={false} />
              </WebGraphCanvas>
            </section>
          )}

          <p className="text-xs text-muted-foreground">
            Click a member to inspect their connections and spaces, or double-click to open their IS Web profile.
          </p>
        </section>

        <aside className="flex flex-col gap-4">
          <div className="rounded-xl border border-border bg-card p-4">
            <h2 className="text-sm font-semibold">
              {selectedEntity ? selectedEntity.title : "All IV Participants & Spaces"}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {graph.nodes.length} {graph.nodes.length === 1 ? "member" : "members"} · {graph.edges.length} confirmed{" "}
              {graph.edges.length === 1 ? "relation" : "relations"}
            </p>
            {selectedEntity ? (
              <div className="mt-3 flex items-center gap-2">
                <Link
                  href={entityHref(selectedEntity.entityType, selectedEntity.slug)}
                  className="text-xs font-medium text-primary underline underline-offset-4 hover:opacity-80"
                >
                  Open {selectedEntity.entityType} workspace →
                </Link>
                <Button type="button" variant="ghost" size="xs" onClick={() => handleSelectEntity(null)}>
                  Show all
                </Button>
              </div>
            ) : null}
          </div>

          {selectedMember ? (
            <div className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-card p-4">
              <div className="flex items-center gap-3">
                <Avatar
                  name={selectedMember.displayName}
                  url={selectedMember.avatarUrl}
                  className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted text-sm font-semibold text-muted-foreground"
                />
                <div className="min-w-0">
                  <p className="truncate font-semibold">{selectedMember.displayName ?? "IS Member"}</p>
                  <Link
                    href={`/members/${selectedMember.slug ?? selectedMember.id}`}
                    className="text-xs text-primary underline underline-offset-4 hover:opacity-80"
                  >
                    Open IS Web profile →
                  </Link>
                </div>
              </div>

              {memberSpaces.length > 0 ? (
                <div className="flex flex-col gap-1.5 border-t border-border pt-2">
                  <p className="text-xs font-medium text-muted-foreground">Active in</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {memberSpaces.map((space) => (
                      <li key={space.id}>
                        <Link
                          href={entityHref(space.entityType, space.slug)}
                          className="inline-block rounded-full border border-border bg-background px-2.5 py-0.5 text-xs hover:bg-accent"
                        >
                          {space.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
            <h2 className="text-sm font-semibold">Funds &amp; Ventures ({graph.entities.length})</h2>
            {graph.entities.length === 0 ? (
              <p className="text-xs text-muted-foreground">No visible Funds or Ventures yet.</p>
            ) : (
              <ul className="flex max-h-60 flex-col gap-1.5 overflow-y-auto pr-1">
                {graph.entities.map((entity) => {
                  const active = selectedEntityId === entity.id;
                  return (
                    <li key={entity.id} className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelectEntity(active ? null : entity.id)}
                        className={cn(
                          "min-w-0 flex-1 truncate rounded-md px-2 py-1 text-left text-xs transition-colors",
                          active ? "bg-accent font-medium text-accent-foreground" : "text-foreground hover:bg-muted",
                        )}
                      >
                        {entity.title}
                      </button>
                      <span className="shrink-0 text-[11px] text-muted-foreground">{entity.memberCount}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
            <h2 className="text-sm font-semibold">Members in View ({graph.nodes.length})</h2>
            {graph.nodes.length === 0 ? (
              <p className="text-xs text-muted-foreground">No members in current filter.</p>
            ) : (
              <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto pr-1">
                {graph.nodes.map((member) => {
                  const isSelected = selectedNodeId === member.id;
                  return (
                    <li key={member.id} className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedNodeId(isSelected ? null : member.id)}
                        className={cn(
                          "min-w-0 flex-1 truncate rounded-md px-2 py-1 text-left text-xs transition-colors",
                          isSelected
                            ? "bg-accent font-medium text-accent-foreground"
                            : "text-foreground hover:bg-muted",
                        )}
                      >
                        {member.displayName ?? "IS Member"}
                      </button>
                      <Link
                        href={`/members/${member.slug ?? member.id}`}
                        className="shrink-0 text-[11px] text-muted-foreground underline hover:text-foreground"
                      >
                        Profile
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
