"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useMemo } from "react";

import { relationMiniMapQueryKey } from "@/app/myweb/query-keys";
import type { FitPadding } from "@/app/myweb/use-web-graph-simulation";
import { WebGraphCanvas } from "@/app/myweb/web-graph-canvas";
import { computeNormalization, type Normalize } from "@/app/myweb/web-graph-layout";
import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { apiClient } from "@/lib/api";
import type { RelationMiniMap } from "@/lib/api-types";
import { memberHref } from "@/lib/member-href";
import { readJson } from "@/lib/read-json";

// A read-only WebGraphCanvas on a member's profile: the member (emphasized,
// unpinned), their strong connections, and the viewer's lit path to them.

// Roomier than the full graph's 4.5%: avatars are fixed-size, so a wide path on
// a narrow screen needs margin to keep the end labels in frame.
export const MINI_MAP_FIT_PADDING: FitPadding = "5.4%";

// A small target, so fitView zooms in and avatars and names read larger in the
// embed. Bounding-box framing suits a short path better than neighbor spacing.
// Module-level, since a new identity makes the canvas re-fit.
const MINI_MAP_NORMALIZATION_TARGET = 280;
const miniMapNormalize: Normalize = (points) => computeNormalization(points, MINI_MAP_NORMALIZATION_TARGET);

const fetchMiniMap = async (profileId: string): Promise<RelationMiniMap> =>
  readJson(
    await apiClient.api.relations["mini-map"][":profileId"].$get({ param: { profileId } }),
    "relations/mini-map",
  );

// Both directions per hop, as in pathToCenter.
const pathEdgeIds = (path: readonly string[]): Set<string> => {
  const ids = new Set<string>();
  for (let i = 0; i + 1 < path.length; i++) {
    ids.add(`${path[i]}->${path[i + 1]}`);
    ids.add(`${path[i + 1]}->${path[i]}`);
  }
  return ids;
};

// Square so the page reserves the same footprint in loading / error / rendered
// states. bg-canvas + the xy var match the full graph's canvas surface.
const BOX_CLASS =
  "aspect-square w-full overflow-hidden rounded border border-border bg-canvas [--xy-background-color:var(--color-canvas)]";

export function ProfileMiniMap({ profileId, memberName }: { profileId: string; memberName: string | null }) {
  const router = useRouter();
  const { data, isPending, isError } = useQuery({
    queryKey: relationMiniMapQueryKey(profileId),
    queryFn: () => fetchMiniMap(profileId),
  });

  const litNodeIds = useMemo(() => new Set(data?.pathToViewer ?? []), [data?.pathToViewer]);
  const litEdgeIds = useMemo(() => pathEdgeIds(data?.pathToViewer ?? []), [data?.pathToViewer]);
  // No hover here, so every node keeps its name.
  const labeledNodeIds = useMemo(() => new Set((data?.nodes ?? []).map((n) => n.id)), [data?.nodes]);
  // Memoized so the canvas's layout effect (keyed on the subgraph) doesn't
  // rebuild the simulation on every render.
  const subgraph = useMemo(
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
      <div className={`${BOX_CLASS} flex items-center justify-center`}>
        <ErrorText>Couldn't load the map.</ErrorText>
      </div>
    );
  }
  if (isPending || !subgraph) {
    return (
      <div className={`${BOX_CLASS} flex items-center justify-center`}>
        <HelperText>Loading map…</HelperText>
      </div>
    );
  }

  return (
    <div className={BOX_CLASS} role="img" aria-label={`Your relational path to ${memberName ?? "this member"}`}>
      <WebGraphCanvas
        subgraph={subgraph}
        litNodeIds={litNodeIds}
        litEdgeIds={litEdgeIds}
        dimUnlit={false}
        labeledNodeIds={labeledNodeIds}
        selectedNodeId={null}
        viewerCueNodeId={subgraph.viewerId}
        interactive={false}
        fitViewPadding={MINI_MAP_FIT_PADDING}
        normalize={miniMapNormalize}
        // Read-only: a click opens the member's profile (no selection state).
        onNodeClick={(_event, node) => {
          router.push(memberHref(node.data));
        }}
      />
    </div>
  );
}
