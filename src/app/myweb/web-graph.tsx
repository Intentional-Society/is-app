"use client";

import "@xyflow/react/dist/style.css";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Controls, Panel } from "@xyflow/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api";
import { memberHref } from "@/lib/member-href";
import { readJson } from "@/lib/read-json";
import { isRelationValue, type RelationValue } from "@/lib/relation-value";

import {
  DEFAULT_SPACING,
  DEFAULT_SUBGRAPH_VIEW,
  defaultValueFilter,
  parseStoredSpacing,
  parseStoredValueFilter,
  parseStoredView,
  RELATION_SUBGRAPH_QUERY_KEY,
  type RelationValueFilter,
  SPACING_STORAGE_KEY,
  type SubgraphViewOptions,
  VALUE_FILTER_STORAGE_KEY,
  VIEW_STORAGE_KEY,
} from "./query-keys";
import type { RelatingTarget } from "./relating-dialog";
import { useCanvasBox } from "./use-canvas-box";
import { WebGraphCanvas } from "./web-graph-canvas";
import { WebGraphControls } from "./web-graph-controls";
import { filterSubgraphByValue } from "./web-graph-filtering";
import { computeNeighborNormalization, NEIGHBOR_GAP_BASE } from "./web-graph-layout";
import type { EdgeInteraction } from "./web-graph-renderers";
import { edgeEndpoints, pathToCenter, shortestPathTree } from "./web-graph-selection";

const fetchSubgraph = async (opts: SubgraphViewOptions) =>
  readJson(await apiClient.api.relations.subgraph.$get({ query: { hops: String(opts.hops) } }), "relations/subgraph");

// The view↔edit toggle animates only the canvas height (top-anchored); ReactFlow
// re-fits each frame so the graph scales with the box. Sizing is in useCanvasBox.
const MODE_ANIM_MS = 1000;
const MODE_ANIM_EASE = "cubic-bezier(0.45, 0, 0.55, 1)"; // accelerate + decelerate

export function WebGraph({
  expanded,
  onOpenRelating,
  onReplayTour,
  mode,
  onEdit,
  onDone,
  donePending,
  doneError,
}: {
  // View mode fills the available space (aspect clamped to 3:4–4:3); edit mode
  // is a shorter strip so the suggestion feed below stays in view.
  expanded: boolean;
  onOpenRelating: (target: RelatingTarget) => void;
  onReplayTour: () => void;
  // The Edit/Done toggle renders in the canvas corner; its state and mutation
  // live in MyWeb.
  mode: "edit" | "view";
  onEdit: () => void;
  onDone: () => void;
  donePending: boolean;
  doneError: boolean;
}) {
  const router = useRouter();
  const [view, setView] = useState<SubgraphViewOptions>(DEFAULT_SUBGRAPH_VIEW);
  const [hintOpen, setHintOpen] = useState(false);
  // Set once `view` is reconciled with localStorage, and once that view's own
  // data has landed; together they gate the first paint.
  const [viewHydrated, setViewHydrated] = useState(false);
  const [initialReady, setInitialReady] = useState(false);
  // Which relation depths (1..4) are drawn: a client-side cull, so toggling
  // needs no refetch. Lazy init so the default Set isn't a shared singleton.
  const [valueFilter, setValueFilter] = useState<RelationValueFilter>(defaultValueFilter);
  // A multiplier on the rendered neighbor gap (<1 denser, >1 airier).
  const [spacing, setSpacing] = useState<number>(DEFAULT_SPACING);

  // Restored in an effect, not the useState initializers, so SSR markup matches
  // the hydrated tree. A stored view other than the prefetched default costs one
  // client refetch.
  useEffect(() => {
    const stored = parseStoredView(window.localStorage.getItem(VIEW_STORAGE_KEY));
    if (stored && stored.hops !== DEFAULT_SUBGRAPH_VIEW.hops) setView(stored);
    const storedFilter = parseStoredValueFilter(window.localStorage.getItem(VALUE_FILTER_STORAGE_KEY));
    if (storedFilter) setValueFilter(storedFilter);
    const storedSpacing = parseStoredSpacing(window.localStorage.getItem(SPACING_STORAGE_KEY));
    if (storedSpacing !== null) setSpacing(storedSpacing);
    setViewHydrated(true);
  }, []);

  useEffect(() => {
    window.localStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify(view));
  }, [view]);

  useEffect(() => {
    window.localStorage.setItem(VALUE_FILTER_STORAGE_KEY, JSON.stringify([...valueFilter]));
  }, [valueFilter]);

  useEffect(() => {
    window.localStorage.setItem(SPACING_STORAGE_KEY, JSON.stringify(spacing));
  }, [spacing]);
  // Keyed by view, so toggling refetches; the relating dialog's invalidation of
  // the bare subgraph key still hits every variant.
  const { data, isPending, isError, isPlaceholderData } = useQuery({
    queryKey: [...RELATION_SUBGRAPH_QUERY_KEY, view] as const,
    queryFn: () => fetchSubgraph(view),
    // The default view is prefetched server-side; don't refetch it on mount.
    staleTime: 60_000,
    // Keeps the old graph on screen while a toggled view fetches.
    placeholderData: keepPreviousData,
  });

  // Hold the first paint until the stored view has its own data, so the
  // prefetched 2-hop default doesn't flash before a stored 1-hop view replaces
  // it. A one-way latch: later toggles still get keepPreviousData's swap.
  useEffect(() => {
    if (viewHydrated && !isPending && !isPlaceholderData) setInitialReady(true);
  }, [viewHydrated, isPending, isPlaceholderData]);

  // The depth cull runs before layout, rendering and path-finding, so hiding a
  // depth thins the web (orphaned nodes leave) rather than just hiding lines.
  const filtered = useMemo(() => {
    if (!data) return null;
    const sub = filterSubgraphByValue(data.nodes, data.edges, data.centerId, valueFilter);
    // Here you are viewer, layout root, pinned origin and emphasized node; the
    // mini-map gives root and emphasis to the profile member.
    return {
      centerId: data.centerId,
      viewerId: data.centerId,
      nodes: sub.nodes,
      edges: sub.edges,
      rootId: data.centerId,
      pinnedNodeId: data.centerId,
      emphasizedNodeId: data.centerId,
    };
  }, [data, valueFilter]);

  // Scale the settled layout so neighbors render a fixed gap apart, whatever the
  // node count or clustering. A new identity per spacing change makes the
  // canvas re-fit.
  const normalize = useMemo(
    () => (points: ReadonlyArray<{ x: number; y: number }>) =>
      computeNeighborNormalization(points, spacing * NEIGHBOR_GAP_BASE),
    [spacing],
  );

  const toggleValue = useCallback((value: RelationValue) => {
    setValueFilter((cur) => {
      const next = new Set(cur);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }, []);

  // The canvas hands over its fitView on mount, for the per-frame refit below.
  const fitViewRef = useRef<(() => void) | null>(null);
  const handleCanvasReady = useCallback((fitView: () => void) => {
    fitViewRef.current = fitView;
  }, []);

  const { wrapRef, dims, animateHeight } = useCanvasBox();

  // On a mode toggle, re-fit every frame of the CSS height transition so the
  // graph zooms with the box (inheriting its easing). Skips the initial mount,
  // which the simulation fits.
  const firstModeRef = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: expanded triggers the per-toggle re-fit
  useEffect(() => {
    if (firstModeRef.current) {
      firstModeRef.current = false;
      return;
    }
    const start = performance.now();
    let raf = requestAnimationFrame(function tick(now: number) {
      fitViewRef.current?.();
      raf = now - start < MODE_ANIM_MS + 60 ? requestAnimationFrame(tick) : 0;
    });
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  }, [expanded]);

  // Edge numbers are hidden until revealed by:
  //   - hover (desktop): a preview while the pointer is on the line or number,
  //     suppressed while an edge is selected.
  //   - selection (click/tap): shown until a click elsewhere. A second click on
  //     the selected line, or a click on the number, opens the relating dialog.
  // endPreviewSoon delays the hover hide so the pointer can travel from the line
  // onto the number, whose mouseenter (previewEdge) cancels it.
  const [hoverEdgeId, setHoverEdgeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  // Selecting a node clears the edge selection, and vice versa.
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoverNodeId, setHoverNodeId] = useState<string | null>(null);
  // Lets the stable previewEdge callback read the current selection.
  const selectedEdgeRef = useRef<string | null>(null);
  useEffect(() => {
    selectedEdgeRef.current = selectedEdgeId;
  }, [selectedEdgeId]);
  const previewTimer = useRef<number | null>(null);
  const clearPreviewTimer = useCallback(() => {
    if (previewTimer.current !== null) {
      clearTimeout(previewTimer.current);
      previewTimer.current = null;
    }
  }, []);
  const previewEdge = useCallback(
    (edgeId: string) => {
      if (selectedEdgeRef.current !== null) return; // hover off while an edge is selected
      clearPreviewTimer();
      setHoverEdgeId(edgeId);
    },
    [clearPreviewTimer],
  );
  const endPreviewSoon = useCallback(() => {
    clearPreviewTimer();
    previewTimer.current = window.setTimeout(() => setHoverEdgeId(null), 120);
  }, [clearPreviewTimer]);
  const clearSelection = useCallback(() => {
    clearPreviewTimer();
    setHoverEdgeId(null);
    setSelectedEdgeId(null);
    setSelectedNodeId(null);
  }, [clearPreviewTimer]);
  useEffect(() => clearPreviewTimer, [clearPreviewTimer]);

  // A selected node lights its shortest path back to the center; the rest dims.
  const parentByNode = useMemo(
    () => (filtered ? shortestPathTree(filtered.edges, filtered.centerId) : new Map<string, string | null>()),
    [filtered],
  );
  const { pathNodeIds, pathEdgeIds } = useMemo(
    () => pathToCenter(selectedNodeId, parentByNode),
    [selectedNodeId, parentByNode],
  );

  // A lit path also reveals the numbers on its edges.
  const edgeInteraction = useMemo<EdgeInteraction>(
    () => ({
      openRelating: onOpenRelating,
      hoverEdgeId,
      selectedEdgeId,
      litEdgeIds: pathEdgeIds,
      previewEdge,
      endPreviewSoon,
    }),
    [onOpenRelating, hoverEdgeId, selectedEdgeId, pathEdgeIds, previewEdge, endPreviewSoon],
  );

  // Only a node selection dims; an edge selection just reveals its number.
  const dimUnlit = selectedNodeId !== null;

  // Raised to the top of the z-stack so their names read above neighbors: the
  // hovered node and both endpoints of a hovered edge.
  const hoveredNodeIds = useMemo(() => {
    const ids = new Set<string>();
    if (hoverNodeId) ids.add(hoverNodeId);
    if (hoverEdgeId) {
      const [relatorId, relateeId] = edgeEndpoints(hoverEdgeId);
      ids.add(relatorId);
      ids.add(relateeId);
    }
    return ids;
  }, [hoverNodeId, hoverEdgeId]);

  // Names show for the lit path, the hover set and a selected edge's endpoints.
  const labeledNodeIds = useMemo(() => {
    const ids = new Set<string>(pathNodeIds);
    for (const id of hoveredNodeIds) ids.add(id);
    if (selectedEdgeId) {
      const [relatorId, relateeId] = edgeEndpoints(selectedEdgeId);
      ids.add(relatorId);
      ids.add(relateeId);
    }
    return ids;
  }, [pathNodeIds, hoveredNodeIds, selectedEdgeId]);

  const empty = !data || data.nodes.length === 0;

  if (isError) return <ErrorText className="text-base">Couldn't load your web.</ErrorText>;
  // After the error check, so a failed load can't hold this forever.
  if (isPending || !initialReady) {
    return <HelperText size="base">Loading your web…</HelperText>;
  }
  if (empty) {
    return (
      <HelperText size="base">
        No connections yet — start relating to members in Edit mode and they&apos;ll appear here.
      </HelperText>
    );
  }
  // Narrows the memo; data is present past the guards above.
  if (!filtered) return null;

  const heightPx = dims ? (expanded ? dims.viewH : dims.editH) : undefined;

  return (
    // useCanvasBox measures this full-width wrapper, not the box it sizes, which
    // would be circular.
    <div ref={wrapRef} className="w-full">
      <div
        data-tour="graph"
        style={{
          width: dims ? `${dims.width}px` : undefined,
          height: heightPx ? `${heightPx}px` : undefined,
          transition: animateHeight ? `height ${MODE_ANIM_MS}ms ${MODE_ANIM_EASE}` : undefined,
        }}
        className="mx-auto overflow-hidden rounded border border-border bg-canvas [--xy-background-color:var(--color-canvas)]"
      >
        {/* Gated on dims: mounting ReactFlow before the first measurement logs
         * its "parent needs a width and a height" warning (#004, see #479).
         * dims never returns to null, so this never unmounts the canvas. */}
        {dims && (
          <WebGraphCanvas
            subgraph={filtered}
            litNodeIds={pathNodeIds}
            litEdgeIds={pathEdgeIds}
            dimUnlit={dimUnlit}
            labeledNodeIds={labeledNodeIds}
            selectedNodeId={selectedNodeId}
            hoverNodeIds={hoveredNodeIds}
            hoverEdgeId={hoverEdgeId}
            edgeInteraction={edgeInteraction}
            normalize={normalize}
            onReady={handleCanvasReady}
            onEdgeMouseEnter={(_event, edge) => previewEdge(edge.id)}
            onEdgeMouseLeave={() => endPreviewSoon()}
            onEdgeClick={(_event, edge) => {
              clearPreviewTimer();
              setSelectedNodeId(null);
              if (selectedEdgeId === edge.id) {
                const d = edge.data;
                if (d?.isOutgoing) {
                  onOpenRelating({
                    id: d.relateeId,
                    displayName: d.relateeName,
                    currentValue: isRelationValue(d.value) ? d.value : null,
                  });
                }
                return;
              }
              setSelectedEdgeId(edge.id);
            }}
            onPaneClick={() => clearSelection()}
            onNodeClick={(_event, node) => {
              // A re-click toggles the selection off.
              clearPreviewTimer();
              setHoverEdgeId(null);
              setSelectedEdgeId(null);
              setSelectedNodeId((cur) => (cur === node.id ? null : node.id));
            }}
            onNodeMouseEnter={(_event, node) => setHoverNodeId(node.id)}
            onNodeMouseLeave={() => setHoverNodeId(null)}
            onNodeDoubleClick={(_event, node) => {
              router.push(memberHref(node.data));
            }}
          >
            {/* Zoom buttons for those who can't scroll-zoom. The lock toggle is
             * hidden: selection and connection are already disabled. */}
            <Controls position="top-left" showInteractive={false} />
            <Panel position="bottom-left" className="flex flex-col items-start gap-2">
              {doneError && (
                <p
                  role="alert"
                  className="max-w-[16rem] rounded border border-border bg-background/90 p-2 text-sm text-destructive"
                >
                  Couldn&apos;t save your update — your relationships are still saved.
                </p>
              )}
              {mode === "edit" ? (
                <Button variant="secondary" data-tour="done-button" disabled={donePending} onClick={onDone}>
                  {donePending ? "Saving…" : "Done"}
                </Button>
              ) : (
                <Button onClick={onEdit}>Edit</Button>
              )}
            </Panel>
            <Panel position="bottom-right" className="flex flex-row-reverse items-end gap-2">
              {/* Click, not hover, so touch devices can reach the hints. */}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={hintOpen ? "Hide canvas tips" : "Show canvas tips"}
                aria-expanded={hintOpen}
                aria-controls="web-graph-hints"
                onClick={() => setHintOpen((h) => !h)}
                className="rounded-full border border-border bg-background/90 font-bold"
              >
                ?
              </Button>
              {hintOpen && (
                <div
                  id="web-graph-hints"
                  className="flex max-w-[18rem] flex-col gap-2 rounded border border-border bg-background/90 p-2 text-sm text-muted-foreground"
                >
                  <ul className="flex flex-col gap-1">
                    <li>Drag the background to pan.</li>
                    <li>Drag a circle to reposition it.</li>
                    <li>Scroll or pinch to zoom.</li>
                    <li>Single-click a circle to highlight its path to you.</li>
                    <li>Double-click a circle to open their profile.</li>
                    <li>
                      <span className="font-medium text-foreground">Friends-of-friends</span> adds your
                      connections&apos; connections.
                    </li>
                    <li>
                      Toggle <span className="font-medium text-foreground">1–4</span> to show only those relationship
                      depths.
                    </li>
                  </ul>
                  <button
                    type="button"
                    onClick={() => {
                      setHintOpen(false);
                      onReplayTour();
                    }}
                    className="self-start text-foreground underline underline-offset-2 hover:text-primary"
                  >
                    Replay guided tour
                  </button>
                </div>
              )}
            </Panel>
            <WebGraphControls
              hops={view.hops}
              onHopsChange={(hops) => setView((v) => ({ ...v, hops }))}
              valueFilter={valueFilter}
              onToggleValue={toggleValue}
              spacing={spacing}
              onSpacingChange={setSpacing}
            />
          </WebGraphCanvas>
        )}
      </div>
    </div>
  );
}
