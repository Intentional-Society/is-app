"use client";

import type { Edge, Node, NodeChangeset, OnNodeDrag, ReactFlowInstance } from "@xyflow/react";
import { forceCollide, forceLink, forceManyBody, forceSimulation, type Simulation } from "d3-force";
import { useCallback, useEffect, useRef, useState } from "react";

import { edgeAvoidance, linkDistance, type Normalize, radialSeed } from "./web-graph-layout";
import type { EdgeData, MemberNodeData, SubgraphNode } from "./web-graph-renderers";

// d3-force mutates these in place; ReactFlow's Node objects are derived from
// them at each paint.
type SimNode = {
  id: string;
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
};

type SimEdge = {
  source: string | SimNode;
  target: string | SimNode;
  value: number;
};

// A fitView margin, as a share of the canvas on each side. xyflow reads a bare
// number as pixels, so the unit is part of the type.
export type FitPadding = `${number}%`;

// Padding for every fitView — initial, settle, mode-toggle and the Controls
// button — so they all frame the web identically and no zoom shift creeps in
// between them.
export const FIT_VIEW_PADDING: FitPadding = "4.5%";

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

type FlowInstance = ReactFlowInstance<Node<MemberNodeData>, Edge<EdgeData>>;

type WebGraphSimulation = {
  nodes: Node<MemberNodeData>[];
  onNodesChange: (changes: NodeChangeset<Node<MemberNodeData>>) => void;
  onNodeDragStart: OnNodeDrag<Node<MemberNodeData>>;
  onNodeDrag: OnNodeDrag<Node<MemberNodeData>>;
  onNodeDragStop: OnNodeDrag<Node<MemberNodeData>>;
  // Registers the ReactFlow instance (onInit) so the layout can fit the
  // viewport as it settles.
  registerFlow: (instance: FlowInstance) => void;
  // A user pan/zoom: auto-fitting backs off and leaves their view alone.
  markUserMoved: () => void;
  // Refits at the shared padding; the parent drives it during the mode
  // height animation.
  fitView: () => void;
  // The simulation has ended and its closing fit has landed, so the layout and
  // viewport hold still until the next data change or drag.
  layoutSettled: boolean;
};

// Owns the d3-force layout: builds the simulation over the filtered subgraph,
// paints normalized render positions into `nodes`, fits the viewport as the
// layout settles, and integrates node dragging.
export function useWebGraphSimulation(
  filtered: SimulationSubgraph | null,
  fitPadding: FitPadding = FIT_VIEW_PADDING,
  normalize: Normalize,
): WebGraphSimulation {
  const [nodes, setNodes] = useState<Node<MemberNodeData>[]>([]);
  // Padding and normalization live in refs so the stable callbacks and the
  // sim-build effect read the latest without re-subscribing. The mini-map pads
  // roomier; the full graph swaps `normalize` as the spacing slider moves.
  const fitPaddingRef = useRef(fitPadding);
  fitPaddingRef.current = fitPadding;
  const normalizeRef = useRef(normalize);
  normalizeRef.current = normalize;
  const simRef = useRef<Simulation<SimNode, SimEdge> | null>(null);
  // fitView only auto-fires on first mount, so the settling layout refits
  // through this instance.
  const flowRef = useRef<FlowInstance | null>(null);
  // Shared with the drag handlers, which set fx/fy on the sim node directly.
  const simNodesByIdRef = useRef<Map<string, SimNode>>(new Map());
  const normRef = useRef<{ cx: number; cy: number; scale: number } | null>(null);
  const draggedNodeIdRef = useRef<string | null>(null);
  // Once the user pans/zooms, auto-fitting stops yanking the viewport back.
  const userMovedViewportRef = useRef(false);
  // Set at the sim's first "end". Until then every paint refits so the viewport
  // tracks the settling graph; after it only explicit fits run, so a
  // drag-induced re-warm doesn't move the viewport.
  const initialSettleDoneRef = useRef(false);
  const [layoutSettled, setLayoutSettled] = useState(false);

  // Build (or rebuild) the simulation whenever the subgraph changes.
  useEffect(() => {
    if (!filtered) return;
    setLayoutSettled(false);
    const { rootId, pinnedNodeId, emphasizedNodeId, nodes: subNodes, edges: subEdges } = filtered;

    // Positions persist across data changes (a new relation, a hops or depth
    // toggle) so the web doesn't reshuffle. Only a first layout gets the
    // deterministic radial seed (you at the origin, the first ring around you,
    // friends-of-friends by their friend), so d3-force polishes a near-correct
    // layout instead of untangling random scatter. See radialSeed.
    const prevById = simNodesByIdRef.current;
    const isFirstLayout = prevById.size === 0;
    const seed = isFirstLayout
      ? radialSeed(
          subNodes.map((n) => n.id),
          subEdges,
          rootId,
        )
      : null;
    const simNodes: SimNode[] = subNodes.map((n) => {
      // Pin holds the origin and overrides any preserved/seeded position; when
      // nothing is pinned the cloud floats and normalization re-centers it.
      if (n.id === pinnedNodeId) return { id: n.id, x: 0, y: 0, fx: 0, fy: 0 };
      const prev = prevById.get(n.id);
      if (prev) return { id: n.id, x: prev.x, y: prev.y, vx: prev.vx, vy: prev.vy, fx: null, fy: null };
      const seeded = seed?.get(n.id);
      if (seeded) return { id: n.id, x: seeded.x, y: seeded.y, fx: null, fy: null };
      // A new node on an incremental update emerges from the center — where the
      // just-related card flies to — and the sim eases it out.
      return { id: n.id, x: (Math.random() - 0.5) * 12, y: (Math.random() - 0.5) * 12, fx: null, fy: null };
    });
    const simNodeById = new Map(simNodes.map((n) => [n.id, n]));
    simNodesByIdRef.current = simNodeById;
    const simEdges: SimEdge[] = subEdges.map((e) => ({
      source: e.relatorId,
      target: e.relateeId,
      value: e.value,
    }));

    // Start React nodes in render space, so preserved nodes don't flash at raw
    // sim coords before the first tick.
    const norm = normRef.current;
    const toRender = (x: number, y: number) =>
      norm ? { x: (x - norm.cx) * norm.scale, y: (y - norm.cy) * norm.scale } : { x, y };
    setNodes(
      subNodes.map((n) => {
        const sn = simNodeById.get(n.id);
        return {
          id: n.id,
          type: "member",
          position: toRender(sn?.x ?? 0, sn?.y ?? 0),
          data: { ...n, emphasized: n.id === emphasizedNodeId },
          // Dragging the pinned node would fight the pin.
          draggable: n.id !== pinnedNodeId,
          // Overrides ReactFlow's node pointer-events so only the round Avatar
          // is a click target, not the corners around it.
          className: "!pointer-events-none",
        };
      }),
    );

    // d3 ticks at ~60fps; React state updates at most every FRAME_MS (~20/sec).
    // Unthrottled, a dev build can render-storm so hard the browser never
    // paints and the simulation looks blank.
    const FRAME_MS = 50;
    let lastUpdate = 0;
    // No forceCenter: with the viewer pinned at the origin it would only bunch
    // the other nodes onto the center, fighting the link distances.
    //
    // Pushes nodes off the segments of edges they don't belong to (forceCollide
    // only knows node-on-node overlap). edgeAvoidance scales by alpha, so the
    // push fades as the layout cools.
    const forceAvoidEdges = (alpha: number) => {
      for (const n of simNodes) {
        for (const e of simEdges) {
          const a = e.source as SimNode;
          const b = e.target as SimNode;
          if (n === a || n === b) continue;
          const delta = edgeAvoidance(n.x, n.y, a.x, a.y, b.x, b.y, alpha);
          if (!delta) continue;
          n.vx = (n.vx ?? 0) + delta.dvx;
          n.vy = (n.vy ?? 0) + delta.dvy;
        }
      }
    };

    const sim = forceSimulation(simNodes)
      // Gentle re-warm on an incremental update (existing nodes are already at
      // rest, so they barely move); full heat only for a fresh first layout.
      .alpha(isFirstLayout ? 1 : 0.6)
      // The default 0.001 runs ~5s, the last ~3s of it invisible sub-pixel
      // motion; this ends at ~1.8s without hurrying the visible settling.
      .alphaMin(0.08)
      .force("charge", forceManyBody().strength(-800))
      .force(
        "link",
        forceLink<SimNode, SimEdge>(simEdges)
          .id((d) => d.id)
          .distance((link) => linkDistance(link.value)),
      )
      .force("collide", forceCollide(60))
      .force("avoid-edges", forceAvoidEdges)
      .on("tick", () => {
        const now = performance.now();
        if (now - lastUpdate < FRAME_MS) return;
        lastUpdate = now;
        paintFromSim();
      })
      .on("end", () => {
        // Paint (and fit) the final positions before latching the settle
        // closed; the fit below then covers a later drag-induced re-warm.
        paintFromSim();
        initialSettleDoneRef.current = true;
        if (userMovedViewportRef.current) {
          setLayoutSettled(true);
        } else {
          // Settled once the animated fit lands or is interrupted, unless a new
          // subgraph has replaced this simulation meanwhile.
          requestAnimationFrame(async () => {
            await flowRef.current?.fitView({ padding: fitPaddingRef.current, duration: 200 });
            if (simRef.current === sim) setLayoutSettled(true);
          });
        }
      });

    // Paints React node positions from the live simNodes, centered and scaled by
    // the current normalization (see computeNeighborNormalization).
    function paintFromSim() {
      if (simNodes.length === 0) return;
      // Frozen during a drag: recomputing it from the moving cloud would make
      // the dragged node drift away from the cursor.
      let cx: number;
      let cy: number;
      let scale: number;
      if (draggedNodeIdRef.current && normRef.current) {
        ({ cx, cy, scale } = normRef.current);
      } else {
        const norm = normalizeRef.current(simNodes);
        if (!norm) return;
        ({ cx, cy, scale } = norm);
        normRef.current = norm;
      }

      setNodes((prev) => {
        let changed = false;
        const next = prev.map((node) => {
          const sn = simNodeById.get(node.id);
          if (!sn) return node;
          const x = (sn.x - cx) * scale;
          const y = (sn.y - cy) * scale;
          // Ignore sub-pixel moves, so an unchanged array skips the re-render.
          if (Math.abs(x - node.position.x) < 0.5 && Math.abs(y - node.position.y) < 0.5) {
            return node;
          }
          changed = true;
          return { ...node, position: { x, y } };
        });
        return changed ? next : prev;
      });

      // Refit every paint while the initial layout settles, so the viewport
      // tracks it instead of snapping once at the end. (A one-shot rAF fit
      // fires before the normalized nodes reach ReactFlow's store and frames
      // the raw seed.)
      if (!initialSettleDoneRef.current && !userMovedViewportRef.current && !draggedNodeIdRef.current) {
        flowRef.current?.fitView({ padding: fitPaddingRef.current, duration: 0 });
      }
    }

    simRef.current?.stop();
    simRef.current = sim;

    return () => {
      sim.stop();
    };
  }, [filtered]);

  // Without this, a drag never reaches the controlled `nodes` state.
  const onNodesChange = useCallback((changes: NodeChangeset<Node<MemberNodeData>>) => {
    setNodes((nds) => changes.applyTo(nds));
  }, []);

  // A drag pins the node via fx/fy so the rest of the graph relaxes around it;
  // release clears the pin.
  const flowPositionToSim = useCallback((flow: { x: number; y: number }) => {
    const norm = normRef.current;
    if (!norm) return null;
    return { x: flow.x / norm.scale + norm.cx, y: flow.y / norm.scale + norm.cy };
  }, []);
  const onNodeDragStart = useCallback(
    (_event: MouseEvent | TouchEvent, node: Node<MemberNodeData>) => {
      const simNode = simNodesByIdRef.current.get(node.id);
      const sim = flowPositionToSim(node.position);
      if (!simNode || !sim) return;
      draggedNodeIdRef.current = node.id;
      simNode.fx = sim.x;
      simNode.fy = sim.y;
      // alpha(0.3) warms the sim at once; alphaTarget(0.3) holds it there for
      // the drag, or it would cool past alphaMin and freeze mid-pull.
      simRef.current?.alphaTarget(0.3).alpha(0.3).restart();
    },
    [flowPositionToSim],
  );
  const onNodeDrag = useCallback(
    (_event: MouseEvent | TouchEvent, node: Node<MemberNodeData>) => {
      const simNode = simNodesByIdRef.current.get(node.id);
      const sim = flowPositionToSim(node.position);
      if (!simNode || !sim) return;
      simNode.fx = sim.x;
      simNode.fy = sim.y;
    },
    [flowPositionToSim],
  );
  const onNodeDragStop = useCallback((_event: MouseEvent | TouchEvent, node: Node<MemberNodeData>) => {
    const simNode = simNodesByIdRef.current.get(node.id);
    if (simNode) {
      simNode.fx = null;
      simNode.fy = null;
    }
    // Release the alpha target so the sim cools normally back to rest.
    simRef.current?.alphaTarget(0);
    draggedNodeIdRef.current = null;
  }, []);

  const registerFlow = useCallback((instance: FlowInstance) => {
    flowRef.current = instance;
  }, []);
  const markUserMoved = useCallback(() => {
    userMovedViewportRef.current = true;
  }, []);
  const fitView = useCallback(() => {
    flowRef.current?.fitView({ padding: fitPaddingRef.current, duration: 0 });
  }, []);

  // Re-scales the at-rest layout with the current normalization and refits.
  // The spacing slider swaps `normalize` while the sim is usually settled, so
  // paintFromSim (which reads it only on a live tick) wouldn't pick it up.
  // Skipped until the first settle, while the per-paint fit owns the view, and
  // during a drag, which freezes normalization.
  const applyNormalization = useCallback(() => {
    if (!initialSettleDoneRef.current || draggedNodeIdRef.current) return;
    const simById = simNodesByIdRef.current;
    if (simById.size === 0) return;
    const norm = normalizeRef.current([...simById.values()]);
    if (!norm) return;
    normRef.current = norm;
    const { cx, cy, scale } = norm;
    setNodes((prev) =>
      prev.map((node) => {
        const sn = simById.get(node.id);
        return sn ? { ...node, position: { x: (sn.x - cx) * scale, y: (sn.y - cy) * scale } } : node;
      }),
    );
    // Instant, so the view tracks the slider; rAF lets the repainted nodes
    // reach ReactFlow's store first.
    requestAnimationFrame(() => flowRef.current?.fitView({ padding: fitPaddingRef.current, duration: 0 }));
  }, []);

  // Skips the initial mount, where the build/settle path already paints and fits.
  const densityInitRef = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: normalize triggers the re-scale (read via the ref)
  useEffect(() => {
    if (densityInitRef.current) {
      densityInitRef.current = false;
      return;
    }
    applyNormalization();
  }, [normalize, applyNormalization]);

  return {
    nodes,
    onNodesChange,
    onNodeDragStart,
    onNodeDrag,
    onNodeDragStop,
    registerFlow,
    markUserMoved,
    fitView,
    layoutSettled,
  };
}
