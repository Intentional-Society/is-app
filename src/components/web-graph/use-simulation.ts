"use client";

import type { Edge, Node, NodeChangeset, OnNodeDrag, ReactFlowInstance } from "@xyflow/react";
import { useCallback, useEffect, useRef, useState } from "react";

import { createSimulation, holdWarm, letCool, type SimEdge, type SimNode, type WebSimulation } from "./forces";
import { type Framing, type Normalization, toRender, toSim } from "./framing";
import type { EdgeData, MemberNodeData, SubgraphNode } from "./renderers";
import { radialSeed } from "./seed";

// The subgraph the layout runs over, with its three node roles. WebGraph passes
// you for all three; the mini-map splits them (root + emphasis = them, nothing
// pinned).
type SimulationSubgraph = {
  nodes: readonly SubgraphNode[];
  edges: readonly { relatorId: string; relateeId: string; value: number }[];
  // The radial seed's origin; required even when nothing is pinned.
  rootId: string;
  // Fixed at the origin via fx/fy and made non-draggable, or null to let the
  // whole cloud float (normalization re-centers it either way).
  pinnedNodeId: string | null;
  // Drawn as the larger avatar (see MemberNode); purely visual.
  emphasizedNodeId: string | null;
};

type MemberNode = Node<MemberNodeData>;
type FlowInstance = ReactFlowInstance<MemberNode, Edge<EdgeData>>;

type WebGraphSimulation = {
  nodes: MemberNode[];
  onNodesChange: (changes: NodeChangeset<MemberNode>) => void;
  onNodeDragStart: OnNodeDrag<MemberNode>;
  onNodeDrag: OnNodeDrag<MemberNode>;
  onNodeDragStop: OnNodeDrag<MemberNode>;
  // Registers the ReactFlow instance (onInit) so the layout can fit the
  // viewport as it settles.
  registerFlow: (instance: FlowInstance) => void;
  // A user pan/zoom: auto-fitting backs off and leaves their view alone.
  markUserMoved: () => void;
  // Refits at the framing's padding; the parent drives it during the mode
  // height animation.
  fitView: () => void;
  // The simulation has ended and its closing fit has landed, so the layout and
  // viewport hold still until the next data change or drag.
  layoutSettled: boolean;
};

// d3 ticks at ~60fps; React state updates at most this often (~20/sec).
// Unthrottled, a dev build can render-storm so hard the browser never paints and
// the simulation looks blank.
const FRAME_MS = 50;

// Runs the layout: builds the simulation (forces.ts) over the subgraph, paints
// its framed positions into `nodes`, fits the viewport as it settles, and
// integrates node dragging.
export function useSimulation(subgraph: SimulationSubgraph, framing: Framing): WebGraphSimulation {
  const [nodes, setNodes] = useState<MemberNode[]>([]);
  // A ref, so the stable callbacks and the build effect read the latest framing
  // without re-subscribing as the spacing slider moves.
  const framingRef = useRef(framing);
  framingRef.current = framing;
  const simRef = useRef<WebSimulation | null>(null);
  // fitView only auto-fires on first mount, so the settling layout refits
  // through this instance.
  const flowRef = useRef<FlowInstance | null>(null);
  // Shared with the drag handlers, which set fx/fy on the sim node directly.
  const simNodesByIdRef = useRef<Map<string, SimNode>>(new Map());
  const normRef = useRef<Normalization | null>(null);
  const draggedNodeIdRef = useRef<string | null>(null);
  // Once the user pans/zooms, auto-fitting stops yanking the viewport back.
  const userMovedViewportRef = useRef(false);
  // Set at the sim's first "end". Until then every paint refits so the viewport
  // tracks the settling graph; after it the viewport holds still through a drag
  // and refits once the graph has settled again.
  const initialSettleDoneRef = useRef(false);
  const [layoutSettled, setLayoutSettled] = useState(false);

  const fitView = useCallback(
    (duration = 0) => flowRef.current?.fitView({ padding: framingRef.current.padding, duration }),
    [],
  );

  // Moves the drawn nodes to where the simulation has them. The normalization is
  // frozen during a drag: recomputing it from the moving cloud would make the
  // dragged node drift away from the cursor.
  const paint = useCallback(() => {
    const simNodesById = simNodesByIdRef.current;
    if (!draggedNodeIdRef.current || !normRef.current) {
      normRef.current = framingRef.current.normalize([...simNodesById.values()]);
    }
    const norm = normRef.current;
    if (!norm) return;
    setNodes((prev) => {
      let changed = false;
      const next = prev.map((node) => {
        const simNode = simNodesById.get(node.id);
        if (!simNode) return node;
        const position = toRender(norm, simNode);
        // Ignore sub-pixel moves, so an unchanged array skips the re-render.
        if (Math.abs(position.x - node.position.x) < 0.5 && Math.abs(position.y - node.position.y) < 0.5) return node;
        changed = true;
        return { ...node, position };
      });
      return changed ? next : prev;
    });
  }, []);

  // Build (or rebuild) the simulation whenever the subgraph changes.
  useEffect(() => {
    setLayoutSettled(false);
    const { rootId, pinnedNodeId, emphasizedNodeId } = subgraph;

    // Positions persist across data changes (a new relation, a hops or depth
    // toggle) so the web doesn't reshuffle. Only a first layout is seeded.
    const previous = simNodesByIdRef.current;
    const isFirstLayout = previous.size === 0;
    const seed = isFirstLayout
      ? radialSeed(
          subgraph.nodes.map((n) => n.id),
          subgraph.edges,
          rootId,
        )
      : null;
    const simNodes = subgraph.nodes.map(({ id }): SimNode => {
      // The pin holds the origin and overrides any preserved or seeded position.
      if (id === pinnedNodeId) return { id, x: 0, y: 0, fx: 0, fy: 0 };
      const prev = previous.get(id);
      if (prev) return { id, x: prev.x, y: prev.y, vx: prev.vx, vy: prev.vy };
      const seeded = seed?.get(id);
      if (seeded) return { id, ...seeded };
      // A new node on an incremental update emerges from the center — where the
      // just-related card flies to — and the sim eases it out.
      return { id, x: (Math.random() - 0.5) * 12, y: (Math.random() - 0.5) * 12 };
    });
    const simNodesById = new Map(simNodes.map((n) => [n.id, n]));
    simNodesByIdRef.current = simNodesById;
    const simEdges = subgraph.edges.map((e): SimEdge => ({ source: e.relatorId, target: e.relateeId, value: e.value }));

    // Start React nodes in render space, so preserved nodes don't flash at raw
    // sim coords before the first tick.
    const norm = normRef.current ?? { cx: 0, cy: 0, scale: 1 };
    setNodes(
      subgraph.nodes.map((n) => ({
        id: n.id,
        type: "member",
        position: toRender(norm, simNodesById.get(n.id) as SimNode),
        data: { ...n, emphasized: n.id === emphasizedNodeId },
        // Dragging the pinned node would fight the pin.
        draggable: n.id !== pinnedNodeId,
        // Overrides ReactFlow's node pointer-events so only the round Avatar
        // is a click target, not the corners around it.
        className: "!pointer-events-none",
      })),
    );

    let lastPaint = 0;
    const sim = createSimulation(simNodes, simEdges, { isFirstLayout })
      .on("tick", () => {
        const now = performance.now();
        if (now - lastPaint < FRAME_MS) return;
        lastPaint = now;
        paint();
        // Refit every paint while the initial layout settles, so the viewport
        // tracks it instead of snapping once at the end. (A one-shot rAF fit
        // fires before the normalized nodes reach ReactFlow's store and frames
        // the raw seed.)
        if (!initialSettleDoneRef.current && !userMovedViewportRef.current && !draggedNodeIdRef.current) fitView();
      })
      .on("end", () => {
        paint();
        initialSettleDoneRef.current = true;
        if (userMovedViewportRef.current) {
          setLayoutSettled(true);
          return;
        }
        // Settled once the animated fit lands or is interrupted, unless a new
        // subgraph has replaced this simulation meanwhile.
        requestAnimationFrame(async () => {
          await fitView(200);
          if (simRef.current === sim) setLayoutSettled(true);
        });
      });
    simRef.current = sim;

    return () => {
      sim.stop();
    };
  }, [subgraph, paint, fitView]);

  // Without this, a drag never reaches the controlled `nodes` state.
  const onNodesChange = useCallback((changes: NodeChangeset<MemberNode>) => {
    setNodes((nds) => changes.applyTo(nds));
  }, []);

  // A drag holds the node under the pointer via fx/fy, so the rest of the graph
  // relaxes around it; release lets it go.
  const holdAtPointer = useCallback((node: MemberNode): boolean => {
    const simNode = simNodesByIdRef.current.get(node.id);
    if (!simNode || !normRef.current) return false;
    const { x, y } = toSim(normRef.current, node.position);
    simNode.fx = x;
    simNode.fy = y;
    return true;
  }, []);
  const onNodeDragStart = useCallback<OnNodeDrag<MemberNode>>(
    (_event, node) => {
      if (!holdAtPointer(node)) return;
      draggedNodeIdRef.current = node.id;
      setLayoutSettled(false);
      if (simRef.current) holdWarm(simRef.current);
    },
    [holdAtPointer],
  );
  const onNodeDrag = useCallback<OnNodeDrag<MemberNode>>((_event, node) => void holdAtPointer(node), [holdAtPointer]);
  const onNodeDragStop = useCallback<OnNodeDrag<MemberNode>>((_event, node) => {
    const simNode = simNodesByIdRef.current.get(node.id);
    if (simNode) {
      simNode.fx = null;
      simNode.fy = null;
    }
    if (simRef.current) letCool(simRef.current);
    draggedNodeIdRef.current = null;
  }, []);

  const registerFlow = useCallback((instance: FlowInstance) => {
    flowRef.current = instance;
  }, []);
  const markUserMoved = useCallback(() => {
    userMovedViewportRef.current = true;
  }, []);

  // The spacing slider swaps the framing while the layout is usually at rest, so
  // no tick would pick it up. Skipped until the first settle, while every tick
  // repaints and refits anyway, and during a drag, which freezes normalization.
  // biome-ignore lint/correctness/useExhaustiveDependencies: framing triggers the repaint (read via the ref)
  useEffect(() => {
    if (!initialSettleDoneRef.current || draggedNodeIdRef.current) return;
    paint();
    // Instant, so the view tracks the slider; rAF lets the repainted nodes reach
    // ReactFlow's store first.
    requestAnimationFrame(() => void fitView());
  }, [framing, paint, fitView]);

  return {
    nodes,
    onNodesChange,
    onNodeDragStart,
    onNodeDrag,
    onNodeDragStop,
    registerFlow,
    markUserMoved,
    fitView: useCallback(() => void fitView(), [fitView]),
    layoutSettled,
  };
}
