"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Controls, Panel } from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { Button } from "@/components/ui/button";
import { exploreFraming } from "@/components/web-graph/framing";
import { CANVAS_SURFACE } from "@/components/web-graph/look";
import { WebGraphCanvas } from "@/components/web-graph/web-graph-canvas";
import { apiClient } from "@/lib/api";
import type { RelationSubgraph } from "@/lib/api-types";
import { readJson } from "@/lib/read-json";
import { cn } from "@/lib/utils";

import { RELATION_SUBGRAPH_QUERY_KEY, type SubgraphViewOptions } from "./query-keys";
import type { RelatingTarget } from "./relating-dialog";
import { useCanvasBox } from "./use-canvas-box";
import { useWebGraphInteraction } from "./use-web-graph-interaction";
import { WebGraphControls } from "./web-graph-controls";
import { filterSubgraphByValue } from "./web-graph-filtering";
import { WebGraphHints } from "./web-graph-hints";
import { useWebGraphSettings, type WebGraphSettings } from "./web-graph-settings";

const fetchSubgraph = async (opts: SubgraphViewOptions) =>
  readJson(await apiClient.api.relations.subgraph.$get({ query: { hops: String(opts.hops) } }), "relations/subgraph");

// The view↔edit toggle animates only the canvas height (top-anchored); ReactFlow
// re-fits each frame so the graph scales with the box. Sizing is in useCanvasBox.
const MODE_ANIM_MS = 1000;
const MODE_ANIM_EASE = "cubic-bezier(0.45, 0, 0.55, 1)"; // accelerate + decelerate

type WebGraphProps = {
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
};

// Loads your web with the stored settings, then draws it.
export function WebGraph(props: WebGraphProps) {
  const settings = useWebGraphSettings();
  const { restored, view } = settings;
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
  const [initialReady, setInitialReady] = useState(false);
  useEffect(() => {
    if (restored && !isPending && !isPlaceholderData) setInitialReady(true);
  }, [restored, isPending, isPlaceholderData]);

  if (isError) return <ErrorText className="text-base">Couldn't load your web.</ErrorText>;
  // After the error check, so a failed load can't hold this forever.
  if (isPending || !initialReady) return <HelperText size="base">Loading your web…</HelperText>;
  if (data.nodes.length === 0) {
    return (
      <HelperText size="base">
        No connections yet — start relating to members in Edit mode and they&apos;ll appear here.
      </HelperText>
    );
  }
  return <LoadedWebGraph {...props} web={data} settings={settings} />;
}

function LoadedWebGraph({
  web,
  settings,
  expanded,
  onOpenRelating,
  onReplayTour,
  mode,
  onEdit,
  onDone,
  donePending,
  doneError,
}: WebGraphProps & { web: RelationSubgraph; settings: WebGraphSettings }) {
  const { view, setView, valueFilter, toggleValue, spacing, setSpacing } = settings;

  // The depth cull runs before layout, rendering and path-finding, so hiding a
  // depth thins the web (orphaned nodes leave) rather than just hiding lines.
  // Here you are viewer, layout root, pinned origin and emphasized node; the
  // mini-map gives root and emphasis to the profile member.
  const subgraph = useMemo(() => {
    const you = web.centerId;
    return {
      ...filterSubgraphByValue(web.nodes, web.edges, you, valueFilter),
      viewerId: you,
      rootId: you,
      pinnedNodeId: you,
      emphasizedNodeId: you,
    };
  }, [web, valueFilter]);
  const framing = useMemo(() => exploreFraming(spacing), [spacing]);
  const { highlight, edgeInteraction, handlers } = useWebGraphInteraction({
    edges: subgraph.edges,
    centerId: web.centerId,
    onOpenRelating,
  });

  const { wrapRef, dims, animateHeight } = useCanvasBox();
  const heightPx = dims ? (expanded ? dims.viewH : dims.editH) : undefined;

  // The canvas hands over its fitView on mount. On a mode toggle, re-fit every
  // frame of the CSS height transition so the graph zooms with the box
  // (inheriting its easing). Skips the initial mount, which the simulation fits.
  const fitViewRef = useRef<(() => void) | null>(null);
  const handleCanvasReady = useCallback((fitView: () => void) => {
    fitViewRef.current = fitView;
  }, []);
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
        className={cn("mx-auto rounded", CANVAS_SURFACE)}
      >
        {/* Gated on dims: mounting ReactFlow before the first measurement logs
         * its "parent needs a width and a height" warning (#004, see #479).
         * dims never returns to null, so this never unmounts the canvas. */}
        {dims && (
          <WebGraphCanvas
            subgraph={subgraph}
            framing={framing}
            highlight={highlight}
            edgeInteraction={edgeInteraction}
            onReady={handleCanvasReady}
            {...handlers}
          >
            {/* Zoom buttons for those who can't scroll-zoom. The lock toggle is
             * hidden: selection and connection are already disabled. */}
            <Controls position="top-left" showInteractive={false} />
            <Panel position="bottom-left" className="flex flex-col items-start gap-2">
              {doneError && (
                <ErrorText className="max-w-[16rem] rounded border border-border bg-background/90 p-2">
                  Couldn&apos;t save your update — your relationships are still saved.
                </ErrorText>
              )}
              {mode === "edit" ? (
                <Button variant="secondary" data-tour="done-button" disabled={donePending} onClick={onDone}>
                  {donePending ? "Saving…" : "Done"}
                </Button>
              ) : (
                <Button onClick={onEdit}>Edit</Button>
              )}
            </Panel>
            <WebGraphHints onReplayTour={onReplayTour} />
            <WebGraphControls
              hops={view.hops}
              onHopsChange={(hops) => setView({ hops })}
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
