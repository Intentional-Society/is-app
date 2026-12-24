"use client";

import "@xyflow/react/dist/style.css";

import { Controls, type Edge, type EdgeMouseHandler, type Node, type NodeMouseHandler, ReactFlow } from "@xyflow/react";
import { type MouseEvent as ReactMouseEvent, type ReactNode, useEffect, useMemo } from "react";

import type { Framing } from "./framing";
import { decorateEdges, decorateNodes, edgeStyle } from "./look";
import {
  type EdgeData,
  type EdgeInteraction,
  EdgeInteractionContext,
  edgeTypes,
  type MemberNodeData,
  NodeHighlightContext,
  nodeTypes,
  type SubgraphNode,
} from "./renderers";
import { edgeId } from "./traversal";
import { useSimulation } from "./use-simulation";

// The rendering surface every relationship map shares: the force layout, the
// ReactFlow canvas, and the lit, dimmed and hovered looks. Fetching, controls and
// what a click means stay in the wrapper. docs/design-relations.md, "Changing the
// map", says which file to open for what.

// The layout roles are independent so a mini-map can emphasize a member without
// pinning them. WebGraph passes the same id for all four.
export type WebGraphSubgraph = {
  nodes: readonly SubgraphNode[];
  edges: readonly { relatorId: string; relateeId: string; value: number }[];
  // The viewing member; edges leaving this node are editable.
  viewerId: string;
  // The radial seed's origin, the pinned origin, and the larger avatar.
  rootId: string;
  pinnedNodeId: string | null;
  emphasizedNodeId: string | null;
};

const NONE: ReadonlySet<string> = new Set();

// What stands out on the canvas at the moment. The wrapper decides it.
export type Highlight = {
  // Lit (success-green) ids, and whether to dim everything else.
  litNodeIds: ReadonlySet<string>;
  litEdgeIds: ReadonlySet<string>;
  dimUnlit: boolean;
  // Nodes whose name is shown.
  labeledNodeIds: ReadonlySet<string> | "all";
  // The clicked node, kept at hover size.
  selectedNodeId: string | null;
  // Raised to the top of the stack.
  hoverNodeIds: ReadonlySet<string>;
  hoverEdgeId: string | null;
};

// Nothing stands out, and every node keeps its name: a read-only map.
export const NO_HIGHLIGHT: Highlight = {
  litNodeIds: NONE,
  litEdgeIds: NONE,
  dimUnlit: false,
  labeledNodeIds: "all",
  selectedNodeId: null,
  hoverNodeIds: NONE,
  hoverEdgeId: null,
};

export type WebGraphHandlers = {
  onEdgeMouseEnter?: EdgeMouseHandler<Edge<EdgeData>>;
  onEdgeMouseLeave?: EdgeMouseHandler<Edge<EdgeData>>;
  onEdgeClick?: EdgeMouseHandler<Edge<EdgeData>>;
  onPaneClick?: (event: ReactMouseEvent) => void;
  onNodeClick?: NodeMouseHandler<Node<MemberNodeData>>;
  onNodeMouseEnter?: NodeMouseHandler<Node<MemberNodeData>>;
  onNodeMouseLeave?: NodeMouseHandler<Node<MemberNodeData>>;
  onNodeDoubleClick?: NodeMouseHandler<Node<MemberNodeData>>;
};

// Read-only: lock every gesture, and drop minZoom below ReactFlow's 0.5 so
// fitView can honor roomier padding on a small, wide graph.
const LOCKED = {
  zoomOnScroll: false,
  zoomOnPinch: false,
  zoomOnDoubleClick: false,
  panOnDrag: false,
  panOnScroll: false,
  nodesDraggable: false,
  minZoom: 0.1,
};

export function WebGraphCanvas({
  subgraph,
  framing,
  highlight = NO_HIGHLIGHT,
  viewerAsYou = false,
  edgeInteraction = null,
  interactive = true,
  onReady,
  children,
  ...handlers
}: WebGraphHandlers & {
  // A new identity rebuilds the layout.
  subgraph: WebGraphSubgraph;
  // A new identity re-fits the settled layout.
  framing: Framing;
  highlight?: Highlight;
  // Labels the viewer's node "You". Off in the full graph, where you are the
  // center.
  viewerAsYou?: boolean;
  // Edge numbers and the relating dialog; null in read-only views.
  edgeInteraction?: EdgeInteraction | null;
  // False locks pan, zoom and drag, so a mini-map never hijacks page scroll.
  interactive?: boolean;
  // Hands the wrapper fitView for its own animations.
  onReady?: (fitView: () => void) => void;
  // Corner panels rendered inside ReactFlow.
  children?: ReactNode;
}) {
  const { litNodeIds, litEdgeIds, dimUnlit, hoverNodeIds, hoverEdgeId } = highlight;
  const { viewerId } = subgraph;

  // Each edge carries the relatee identity the relating dialog needs.
  const baseEdges = useMemo<Edge<EdgeData>[]>(() => {
    const nameOf = new Map(subgraph.nodes.map((n) => [n.id, n.displayName]));
    return subgraph.edges.map((e) => ({
      id: edgeId(e.relatorId, e.relateeId),
      source: e.relatorId,
      target: e.relateeId,
      type: "numbered",
      // A ±5px invisible hit area for hover and taps.
      interactionWidth: 10,
      style: edgeStyle(e.value),
      data: {
        isOutgoing: e.relatorId === subgraph.viewerId,
        value: e.value,
        relateeId: e.relateeId,
        relateeName: nameOf.get(e.relateeId) ?? null,
      },
    }));
  }, [subgraph]);

  const { registerFlow, markUserMoved, fitView, layoutSettled, nodes, ...drag } = useSimulation(subgraph, framing);

  useEffect(() => onReady?.(fitView), [onReady, fitView]);

  // Passed by context rather than node.data, so a selection doesn't trigger a
  // setNodes pass.
  const nodeHighlight = useMemo(
    () => ({ ...highlight, youId: viewerAsYou ? viewerId : null }),
    [highlight, viewerAsYou, viewerId],
  );

  // A boolean, so the memo below doesn't churn on the handler's identity.
  const edgesClickable = handlers.onEdgeClick != null;
  const decoratedEdges = useMemo(
    () => decorateEdges(baseEdges, { litEdgeIds, dimUnlit, edgesClickable, hoverEdgeId }),
    [baseEdges, litEdgeIds, dimUnlit, edgesClickable, hoverEdgeId],
  );
  const decoratedNodes = useMemo(
    () => decorateNodes(nodes, { litNodeIds, hoverNodeIds }),
    [nodes, litNodeIds, hoverNodeIds],
  );

  return (
    <EdgeInteractionContext.Provider value={edgeInteraction}>
      <NodeHighlightContext.Provider value={nodeHighlight}>
        <ReactFlow
          {...(interactive ? undefined : LOCKED)}
          {...drag}
          {...handlers}
          nodes={decoratedNodes}
          edges={decoratedEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          // Our tokens theme everything xyflow draws (see globals.css), so its
          // light defaults stay put whatever the OS colour scheme.
          forceColorMode="light"
          // Lets the e2e suite wait for the layout instead of guessing a delay.
          data-layout-settled={layoutSettled}
          fitView
          fitViewOptions={{ padding: framing.padding }}
          onInit={registerFlow}
          onMove={(event) => {
            // Programmatic fitView calls pass a null event.
            if (event !== null) markUserMoved();
          }}
          nodesConnectable={false}
          elementsSelectable={false}
          // Enter does nothing on them, so they would only be dead Tab stops.
          nodesFocusable={false}
          edgesFocusable={false}
          proOptions={{ hideAttribution: true }}
        >
          {/* Zoom buttons for those who can't scroll-zoom. The lock toggle is hidden:
              selection and connection are already disabled. */}
          {interactive && (
            <Controls
              position="top-left"
              showInteractive={false}
              // Their zoom reaches onMove as a programmatic one.
              onZoomIn={markUserMoved}
              onZoomOut={markUserMoved}
              fitViewOptions={{ padding: framing.padding }}
            />
          )}
          {children}
        </ReactFlow>
      </NodeHighlightContext.Provider>
    </EdgeInteractionContext.Provider>
  );
}
