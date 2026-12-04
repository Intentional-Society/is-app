"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";

import { ivPortalKey } from "@/app/iv/query-keys";
import type { FitPadding } from "@/app/myweb/use-web-graph-simulation";
import { WebGraphCanvas, type WebGraphCanvasSubgraph } from "@/app/myweb/web-graph-canvas";
import { computeNormalization, type Normalize } from "@/app/myweb/web-graph-layout";
import { ErrorText } from "@/components/error-text";
import { apiClient } from "@/lib/api";
import type { IVWidgetProps } from "@/lib/iv/widgets";
import { readJson } from "@/lib/read-json";

const MINI_MAP_FIT_PADDING: FitPadding = "5.4%";
const MINI_MAP_NORMALIZATION_TARGET = 280;
const miniMapNormalize: Normalize = (points) => computeNormalization(points, MINI_MAP_NORMALIZATION_TARGET);

const EMPTY_SET: ReadonlySet<string> = new Set();

const BOX_CLASS =
  "h-72 w-full overflow-hidden rounded-lg border border-border bg-canvas [--xy-background-color:var(--color-canvas)]";

export function NetworkMiniMapWidget({ widget, context }: IVWidgetProps<"network_mini_map">) {
  const router = useRouter();
  const entityId = context.entity?.id;
  const maxNodes = widget.config.maxNodes;

  const { data, isPending, isError } = useQuery({
    queryKey: [...ivPortalKey(), "network", entityId ?? "all"] as const,
    queryFn: async () =>
      readJson(
        await apiClient.api.iv.portal.network.$get({
          query: entityId ? { entityId } : {},
        }),
        "iv/portal/network",
      ),
  });

  const subgraph = useMemo<WebGraphCanvasSubgraph | null>(() => {
    if (!data || data.nodes.length === 0) return null;
    const limitedNodes =
      typeof maxNodes === "number" && maxNodes > 0 && data.nodes.length > maxNodes
        ? data.nodes.slice(0, maxNodes)
        : data.nodes;
    const nodeSet = new Set(limitedNodes.map((n) => n.id));
    const filteredEdges = data.edges.filter((e) => nodeSet.has(e.relatorId) && nodeSet.has(e.relateeId));
    const rootId = nodeSet.has(data.rootId) ? data.rootId : limitedNodes[0].id;

    return {
      nodes: limitedNodes,
      edges: filteredEdges,
      viewerId: data.viewerId,
      rootId,
      pinnedNodeId: null,
      emphasizedNodeId: nodeSet.has(data.viewerId) ? data.viewerId : rootId,
    };
  }, [data, maxNodes]);

  const labeledNodeIds = useMemo(() => new Set((subgraph?.nodes ?? []).map((n) => n.id)), [subgraph?.nodes]);
  const viewerCueNodeId = useMemo(
    () => (subgraph?.nodes.some((n) => n.id === subgraph.viewerId) ? subgraph.viewerId : null),
    [subgraph],
  );

  if (isError) {
    return (
      <div className={`${BOX_CLASS} flex items-center justify-center p-4`}>
        <ErrorText>Couldn&apos;t load the network mini-map.</ErrorText>
      </div>
    );
  }

  if (isPending) {
    return (
      <div className={`${BOX_CLASS} flex items-center justify-center p-4`}>
        <p className="text-sm text-muted-foreground">Loading network mini-map…</p>
      </div>
    );
  }

  if (!subgraph) {
    return (
      <div className="flex flex-col gap-2">
        <div className={`${BOX_CLASS} flex items-center justify-center p-4`}>
          <p className="text-sm text-muted-foreground">No members in this space yet to map.</p>
        </div>
        <div className="flex justify-end">
          <Link href="/iv/network" className="text-xs underline hover:text-foreground">
            Open full IV Network Map →
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        className={BOX_CLASS}
        role="img"
        aria-label={context.entity ? `Network map for ${context.entity.title}` : "IV network mini-map"}
      >
        <WebGraphCanvas
          subgraph={subgraph}
          litNodeIds={EMPTY_SET}
          litEdgeIds={EMPTY_SET}
          dimUnlit={false}
          labeledNodeIds={labeledNodeIds}
          selectedNodeId={null}
          viewerCueNodeId={viewerCueNodeId}
          interactive={false}
          fitViewPadding={MINI_MAP_FIT_PADDING}
          normalize={miniMapNormalize}
          onNodeClick={(_event, node) => {
            const slug = node.data.slug ?? node.data.id;
            router.push(`/members/${slug}`);
          }}
        />
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {subgraph.nodes.length} {subgraph.nodes.length === 1 ? "member" : "members"} · {subgraph.edges.length}{" "}
          {subgraph.edges.length === 1 ? "connection" : "connections"}
        </span>
        <Link href="/iv/network" className="underline hover:text-foreground">
          Open full IV Network Map →
        </Link>
      </div>
    </div>
  );
}
