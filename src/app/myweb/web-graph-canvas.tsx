"use client";

import "@xyflow/react/dist/style.css";

import { type Edge, type EdgeMouseHandler, type Node, type NodeMouseHandler, ReactFlow } from "@xyflow/react";
import { type MouseEvent as ReactMouseEvent, type ReactNode, useEffect, useMemo } from "react";

import { FIT_VIEW_PADDING, type FitPadding, useWebGraphSimulation } from "./use-web-graph-simulation";
import { edgeStrokeOpacity, edgeStrokeWidth, type Normalize } from "./web-graph-layout";
import {
  type EdgeData,
  type EdgeInteraction,
  EdgeInteractionContext,
  edgeTypes,
  type MemberNodeData,
  type NodeInteraction,
  NodeInteractionContext,
  nodeTypes,
  type SubgraphNode,
} from "./web-graph-renderers";
import { decorateEdges, decorateNodes, edgeId } from "./web-graph-selection";

// Stable default, so the decorateNodes memo doesn't see a fresh Set each render.
const NO_HOVER_NODE_IDS: ReadonlySet<string> = new Set();

// The rendering surface shared by WebGraph and the profile mini-map: the
// d3-force layout, the ReactFlow canvas, the renderer contexts and the lit/dim
// decoration. Fetching, chrome and selection state stay in the wrapper.

// The layout roles are independent so the mini-map can emphasize the profile
// member without pinning them. WebGraph passes the same id for all four.
export type WebGraphCanvasSubgraph = {
  nodes: readonly SubgraphNode[];
  edges: readonly { relatorId: string; relateeId: string; value: number }[];
  // The viewing member; edges leaving this node are editable.
  viewerId: string;
  // The radial-seed root, the pinned origin, and the larger avatar.
  rootId: string;
  pinnedNodeId: string | null;
  emphasizedNodeId: string | null;
};

type WebGraphCanvasProps = {
  subgraph: WebGraphCanvasSubgraph;
  // Lit (success-green) ids, and whether to dim everything else.
  litNodeIds: ReadonlySet<string>;
  litEdgeIds: ReadonlySet<string>;
  dimUnlit: boolean;
  // Nodes whose name is shown; the rest are nameless.
  labeledNodeIds: ReadonlySet<string>;
  // The clicked node, kept at hover size.
  selectedNodeId: string | null;
  // Raised to the top of the stack. Omitted in read-only views.
  hoverNodeIds?: ReadonlySet<string>;
  hoverEdgeId?: string | null;
  // A node whose label reads "You": the mini-map's viewer. Null in the full
  // graph, where you are the center.
  viewerCueNodeId?: string | null;
  // Edge numbers and the relating dialog; null in read-only views.
  edgeInteraction?: EdgeInteraction | null;
  // Share of the canvas kept as breathing room on each side on every fitView.
  fitViewPadding?: FitPadding;
  // A new identity re-fits the settled layout.
  normalize: Normalize;
  // False locks pan, zoom and drag, so the mini-map never hijacks page scroll.
  interactive?: boolean;
  // Hands the wrapper fitView for its own animations.
  onReady?: (fitView: () => void) => void;
  // The wrapper decides what a click means; drag and pan tracking belong to the
  // layout and are handled here.
  onEdgeMouseEnter?: EdgeMouseHandler<Edge<EdgeData>>;
  onEdgeMouseLeave?: EdgeMouseHandler<Edge<EdgeData>>;
  onEdgeClick?: EdgeMouseHandler<Edge<EdgeData>>;
  onPaneClick?: (event: ReactMouseEvent) => void;
  onNodeClick?: NodeMouseHandler<Node<MemberNodeData>>;
  onNodeMouseEnter?: NodeMouseHandler<Node<MemberNodeData>>;
  onNodeMouseLeave?: NodeMouseHandler<Node<MemberNodeData>>;
  onNodeDoubleClick?: NodeMouseHandler<Node<MemberNodeData>>;
  // Corner panels rendered inside ReactFlow.
  children?: ReactNode;
};

export function WebGraphCanvas({
  subgraph,
  litNodeIds,
  litEdgeIds,
  dimUnlit,
  labeledNodeIds,
  selectedNodeId,
  hoverNodeIds = NO_HOVER_NODE_IDS,
  hoverEdgeId = null,
  viewerCueNodeId = null,
  edgeInteraction = null,
  fitViewPadding = FIT_VIEW_PADDING,
  normalize,
  interactive = true,
  onReady,
  onEdgeMouseEnter,
  onEdgeMouseLeave,
  onEdgeClick,
  onPaneClick,
  onNodeClick,
  onNodeMouseEnter,
  onNodeMouseLeave,
  onNodeDoubleClick,
  children,
}: WebGraphCanvasProps) {
  // Each edge carries the relatee identity the relating dialog needs.
  const baseEdges = useMemo<Edge<EdgeData>[]>(() => {
    const { viewerId, nodes, edges } = subgraph;
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    return edges.map((e) => {
      const isOutgoing = e.relatorId === viewerId;
      const relatee = nodeById.get(e.relateeId);
      return {
        id: edgeId(e.relatorId, e.relateeId),
        source: e.relatorId,
        target: e.relateeId,
        type: "numbered",
        // A ±5px invisible hit area for hover and taps.
        interactionWidth: 10,
        style: {
          stroke: "var(--color-canvas-foreground)",
          strokeOpacity: edgeStrokeOpacity(e.value),
          strokeWidth: edgeStrokeWidth(e.value),
          // Eases the lit/dim recolor.
          transition: "stroke 150ms ease",
        },
        data: {
          isOutgoing,
          value: e.value,
          relateeId: e.relateeId,
          relateeName: relatee?.displayName ?? null,
        },
      };
    });
  }, [subgraph]);

  const {
    nodes,
    onNodesChange,
    onNodeDragStart,
    onNodeDrag,
    onNodeDragStop,
    registerFlow,
    markUserMoved,
    fitView,
    layoutSettled,
  } = useWebGraphSimulation(subgraph, fitViewPadding, normalize);

  useEffect(() => onReady?.(fitView), [onReady, fitView]);

  // Passed by context rather than node.data, so a selection doesn't trigger a
  // setNodes pass.
  const nodeInteraction = useMemo<NodeInteraction>(
    () => ({ litNodeIds, dimUnlit, selectedNodeId, labeledNodeIds, viewerCueNodeId }),
    [litNodeIds, dimUnlit, selectedNodeId, labeledNodeIds, viewerCueNodeId],
  );

  // A boolean, so the memo below doesn't churn on the handler's identity.
  const edgesClickable = onEdgeClick != null;

  const decoratedEdges = useMemo(
    () => decorateEdges(baseEdges, { litEdgeIds, dimUnlit, edgesClickable, hoverEdgeId }),
    [baseEdges, litEdgeIds, dimUnlit, edgesClickable, hoverEdgeId],
  );

  const decoratedNodes = useMemo(
    () => decorateNodes(nodes, { litNodeIds, hoverNodeIds }),
    [nodes, litNodeIds, hoverNodeIds],
  );

  // Read-only: lock every gesture, and drop minZoom below ReactFlow's 0.5 so
  // fitView can honor roomier padding on a small, wide graph.
  const lockProps = interactive
    ? undefined
    : {
        zoomOnScroll: false,
        zoomOnPinch: false,
        zoomOnDoubleClick: false,
        panOnDrag: false,
        panOnScroll: false,
        nodesDraggable: false,
        minZoom: 0.1,
      };

  return (
    <EdgeInteractionContext.Provider value={edgeInteraction}>
      <NodeInteractionContext.Provider value={nodeInteraction}>
        <ReactFlow
          {...lockProps}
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
          fitViewOptions={{ padding: fitViewPadding }}
          onInit={registerFlow}
          onEdgeMouseEnter={onEdgeMouseEnter}
          onEdgeMouseLeave={onEdgeMouseLeave}
          onEdgeClick={onEdgeClick}
          onPaneClick={onPaneClick}
          onMove={(event) => {
            // Programmatic fitView calls pass a null event.
            if (event !== null) markUserMoved();
          }}
          onNodesChange={onNodesChange}
          onNodeDragStart={onNodeDragStart}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          nodesConnectable={false}
          elementsSelectable={false}
          proOptions={{ hideAttribution: true }}
          onNodeClick={onNodeClick}
          onNodeMouseEnter={onNodeMouseEnter}
          onNodeMouseLeave={onNodeMouseLeave}
          onNodeDoubleClick={onNodeDoubleClick}
        >
          {children}
        </ReactFlow>
      </NodeInteractionContext.Provider>
    </EdgeInteractionContext.Provider>
  );
}
