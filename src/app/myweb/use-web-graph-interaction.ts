import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { EdgeData, EdgeInteraction } from "@/components/web-graph/renderers";
import {
  breadthFirst,
  edgeEndpoints,
  edgeId,
  edgeIdsAlong,
  pathToStart,
  type Relation,
} from "@/components/web-graph/traversal";
import type { Highlight, WebGraphHandlers } from "@/components/web-graph/web-graph-canvas";
import { memberHref } from "@/lib/member-href";
import { isRelationValue } from "@/lib/relation-value";

import type { RelatingTarget } from "./relating-dialog";

// How long a preview outlives the pointer leaving the line, so the pointer can
// travel onto the number, which then holds it open.
const PREVIEW_LINGER_MS = 120;

type Selected = { kind: "node" | "edge"; id: string } | null;

// What pointing at and clicking your web does:
//
//   - Hovering a node shows its name.
//   - Hovering an edge previews its number and both names, unless an edge is
//     selected.
//   - Clicking a node lights its shortest path back to you, with the numbers and
//     names along it, and dims the rest. Clicking it again undoes that.
//   - Clicking an edge keeps its number up. Clicking your own relationship again,
//     or its number, opens the relating dialog.
//   - Double-clicking a node opens the member's profile.
//   - Clicking the background clears everything.
//
// Only one node or edge is selected at a time.
export function useWebGraphInteraction({
  edges,
  centerId,
  onOpenRelating,
}: {
  edges: readonly Relation[];
  centerId: string;
  onOpenRelating: (target: RelatingTarget) => void;
}): { highlight: Highlight; edgeInteraction: EdgeInteraction; handlers: WebGraphHandlers } {
  const router = useRouter();
  const [selected, setSelected] = useState<Selected>(null);
  const [hoverNodeId, setHoverNodeId] = useState<string | null>(null);
  const [hoverEdgeId, setHoverEdgeId] = useState<string | null>(null);
  const parentOf = useMemo(() => breadthFirst(edges, centerId), [edges, centerId]);
  // A filter can take the selected member or edge off the map; it then counts as
  // unselected until it is back.
  const isShown =
    selected !== null &&
    (selected.kind === "node"
      ? parentOf.has(selected.id)
      : edges.some((e) => edgeId(e.relatorId, e.relateeId) === selected.id));
  const selectedNodeId = isShown && selected.kind === "node" ? selected.id : null;
  const selectedEdgeId = isShown && selected.kind === "edge" ? selected.id : null;

  const lingerTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(lingerTimer.current), []);
  const edgeIsSelected = selectedEdgeId !== null;
  const previewEdge = useCallback(
    (id: string) => {
      if (edgeIsSelected) return;
      clearTimeout(lingerTimer.current);
      setHoverEdgeId(id);
    },
    [edgeIsSelected],
  );
  const endPreviewSoon = useCallback(() => {
    clearTimeout(lingerTimer.current);
    lingerTimer.current = window.setTimeout(() => setHoverEdgeId(null), PREVIEW_LINGER_MS);
  }, []);
  const select = (next: Selected) => {
    clearTimeout(lingerTimer.current);
    setHoverEdgeId(null);
    setSelected(next);
  };

  const openEdge = useCallback(
    (edge: EdgeData) =>
      onOpenRelating({
        id: edge.relateeId,
        displayName: edge.relateeName,
        currentValue: isRelationValue(edge.value) ? edge.value : null,
      }),
    [onOpenRelating],
  );

  // Apart from `highlight`, so hovering a node leaves the lit edges' identity
  // alone and no edge re-renders.
  const lit = useMemo(() => {
    const path = selectedNodeId ? pathToStart(selectedNodeId, parentOf) : [];
    return { nodeIds: new Set(path), edgeIds: edgeIdsAlong(path) };
  }, [parentOf, selectedNodeId]);
  const highlight = useMemo<Highlight>(() => {
    const hovered = [...(hoverNodeId ? [hoverNodeId] : []), ...(hoverEdgeId ? edgeEndpoints(hoverEdgeId) : [])];
    return {
      litNodeIds: lit.nodeIds,
      litEdgeIds: lit.edgeIds,
      dimUnlit: selectedNodeId !== null,
      labeledNodeIds: new Set([...lit.nodeIds, ...hovered, ...(selectedEdgeId ? edgeEndpoints(selectedEdgeId) : [])]),
      selectedNodeId,
      hoverNodeIds: new Set(hovered),
      hoverEdgeId,
    };
  }, [lit, selectedNodeId, selectedEdgeId, hoverNodeId, hoverEdgeId]);

  const edgeInteraction = useMemo<EdgeInteraction>(
    () => ({
      openEdge,
      shownEdgeIds: new Set([...lit.edgeIds, ...[hoverEdgeId, selectedEdgeId].filter((id) => id !== null)]),
      previewEdge,
      endPreviewSoon,
    }),
    [openEdge, lit, hoverEdgeId, selectedEdgeId, previewEdge, endPreviewSoon],
  );

  return {
    highlight,
    edgeInteraction,
    handlers: {
      onNodeMouseEnter: (_event, node) => setHoverNodeId(node.id),
      onNodeMouseLeave: () => setHoverNodeId(null),
      onEdgeMouseEnter: (_event, edge) => previewEdge(edge.id),
      onEdgeMouseLeave: endPreviewSoon,
      onNodeClick: (_event, { id }) => select(id === selectedNodeId ? null : { kind: "node", id }),
      onEdgeClick: (_event, { id, data }) => {
        if (id === selectedEdgeId) {
          if (data?.isOutgoing) openEdge(data);
          return;
        }
        // Keeps the hover, so the edge stays on top while the pointer is on it.
        clearTimeout(lingerTimer.current);
        setSelected({ kind: "edge", id });
      },
      onNodeDoubleClick: (_event, node) => router.push(memberHref(node.data)),
      onPaneClick: () => select(null),
    },
  };
}
