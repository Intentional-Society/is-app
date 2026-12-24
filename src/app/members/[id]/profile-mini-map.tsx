"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useMemo } from "react";

import { relationMiniMapQueryKey } from "@/app/myweb/query-keys";
import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { MINI_MAP_FRAMING } from "@/components/web-graph/framing";
import { CANVAS_SURFACE } from "@/components/web-graph/look";
import { edgeIdsAlong } from "@/components/web-graph/traversal";
import {
  type Highlight,
  NO_HIGHLIGHT,
  WebGraphCanvas,
  type WebGraphSubgraph,
} from "@/components/web-graph/web-graph-canvas";
import { apiClient } from "@/lib/api";
import type { RelationMiniMap } from "@/lib/api-types";
import { memberHref } from "@/lib/member-href";
import { readJson } from "@/lib/read-json";
import { cn } from "@/lib/utils";

// A read-only WebGraphCanvas on a member's profile: the member (emphasized,
// unpinned), their strong connections, and the viewer's lit path to them.

const fetchMiniMap = async (profileId: string): Promise<RelationMiniMap> =>
  readJson(
    await apiClient.api.relations["mini-map"][":profileId"].$get({ param: { profileId } }),
    "relations/mini-map",
  );

// Square so the page reserves the same footprint in loading / error / rendered
// states.
const BOX_CLASS = cn("aspect-square w-full rounded", CANVAS_SURFACE);

export function ProfileMiniMap({ profileId, memberName }: { profileId: string; memberName: string | null }) {
  const router = useRouter();
  const { data, isPending, isError } = useQuery({
    queryKey: relationMiniMapQueryKey(profileId),
    queryFn: () => fetchMiniMap(profileId),
  });

  const highlight = useMemo<Highlight>(() => {
    const path = data?.pathToViewer ?? [];
    return { ...NO_HIGHLIGHT, litNodeIds: new Set(path), litEdgeIds: edgeIdsAlong(path) };
  }, [data?.pathToViewer]);
  // Memoized so the canvas's layout effect (keyed on the subgraph) doesn't
  // rebuild the simulation on every render.
  const subgraph = useMemo<WebGraphSubgraph | null>(
    () =>
      data
        ? {
            nodes: data.nodes,
            edges: data.edges,
            viewerId: data.viewerId,
            // The member is the layout root and the emphasized (larger) node, and
            // nothing is pinned — d3-force floats the layout around them.
            rootId: data.emphasizedId,
            pinnedNodeId: null,
            emphasizedNodeId: data.emphasizedId,
          }
        : null,
    [data],
  );

  if (isError) {
    return (
      <div className={cn(BOX_CLASS, "flex items-center justify-center")}>
        <ErrorText>Couldn't load the map.</ErrorText>
      </div>
    );
  }
  if (isPending || !subgraph) {
    return (
      <div className={cn(BOX_CLASS, "flex items-center justify-center")}>
        <HelperText>Loading map…</HelperText>
      </div>
    );
  }

  return (
    <div className={BOX_CLASS} role="img" aria-label={`Your relational path to ${memberName ?? "this member"}`}>
      <WebGraphCanvas
        subgraph={subgraph}
        framing={MINI_MAP_FRAMING}
        highlight={highlight}
        viewerAsYou
        interactive={false}
        // Read-only: a click opens the member's profile (no selection state).
        onNodeClick={(_event, node) => router.push(memberHref(node.data))}
      />
    </div>
  );
}
