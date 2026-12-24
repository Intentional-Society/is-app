"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";

import { ivPortalKey } from "@/app/iv/query-keys";
import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { MINI_MAP_FRAMING } from "@/components/web-graph/framing";
import { CANVAS_SURFACE } from "@/components/web-graph/look";
import { WebGraphCanvas, type WebGraphSubgraph } from "@/components/web-graph/web-graph-canvas";
import { apiClient } from "@/lib/api";
import type { IVWidgetProps } from "@/lib/iv/widgets";
import { memberHref } from "@/lib/member-href";
import { plural } from "@/lib/plural";
import { readJson } from "@/lib/read-json";
import { cn } from "@/lib/utils";

const BOX_CLASS = cn("h-72 w-full rounded-lg", CANVAS_SURFACE);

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

  const subgraph = useMemo<WebGraphSubgraph | null>(() => {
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

  if (isError) {
    return (
      <div className={cn(BOX_CLASS, "flex items-center justify-center p-4")}>
        <ErrorText>Couldn&apos;t load the network mini-map.</ErrorText>
      </div>
    );
  }

  if (isPending) {
    return (
      <div className={cn(BOX_CLASS, "flex items-center justify-center p-4")}>
        <HelperText>Loading network mini-map…</HelperText>
      </div>
    );
  }

  if (!subgraph) {
    return (
      <div className="flex flex-col gap-2">
        <div className={cn(BOX_CLASS, "flex items-center justify-center p-4")}>
          <HelperText>No members in this space yet to map.</HelperText>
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
          framing={MINI_MAP_FRAMING}
          viewerAsYou
          interactive={false}
          onNodeClick={(_event, node) => router.push(memberHref(node.data))}
        />
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {plural(subgraph.nodes.length, "member")} · {plural(subgraph.edges.length, "connection")}
        </span>
        <Link href="/iv/network" className="underline hover:text-foreground">
          Open full IV Network Map →
        </Link>
      </div>
    </div>
  );
}
