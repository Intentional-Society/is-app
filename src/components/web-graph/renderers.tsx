"use client";

import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getStraightPath,
  Handle,
  type Node,
  type NodeProps,
  Position,
} from "@xyflow/react";
import { createContext, useContext } from "react";

import { Avatar } from "@/components/avatar";
import type { RelationSubgraph } from "@/lib/api-types";
import { cn } from "@/lib/utils";

import { DIM_KEEP, EMPHASIZED_AVATAR, Z } from "./look";
import type { Highlight } from "./web-graph-canvas";

// The custom ReactFlow node and edge, styled with look.ts. Each reads selection
// and hover state from a context, keeping it out of the node/edge data and the
// memos that build them.

export type SubgraphNode = RelationSubgraph["nodes"][number];

export type MemberNodeData = SubgraphNode & {
  // Drawn larger with a primary-colored border.
  emphasized: boolean;
};

export type EdgeData = {
  isOutgoing: boolean;
  value: number;
  relateeId: string;
  relateeName: string | null;
};

// ReactFlow needs handles to anchor edges; two invisible ones at the center
// make edges read as center-to-center lines.
const HANDLE_STYLE = { opacity: 0, top: "50%", pointerEvents: "none" as const };

// `youId` is the node labeled "You", if any.
export const NodeHighlightContext = createContext<(Highlight & { youId: string | null }) | null>(null);

function MemberNode({ id, data }: NodeProps<Node<MemberNodeData>>) {
  const highlight = useContext(NodeHighlightContext);
  if (!highlight) return null;
  const isLit = highlight.litNodeIds.has(id);
  const isDimmed = highlight.dimUnlit && !isLit;
  const isLabeled = highlight.labeledNodeIds === "all" || highlight.labeledNodeIds.has(id);
  const label = highlight.youId === id ? "You" : (data.displayName ?? "—");
  return (
    // Only the Avatar takes clicks; the name and the corners around the round
    // avatar are inert.
    <div className="pointer-events-none flex flex-col items-center gap-1">
      <Handle type="target" position={Position.Top} style={HANDLE_STYLE} />
      <Handle type="source" position={Position.Top} style={HANDLE_STYLE} />
      {/* One box, so the avatar and its dim wash scale together. */}
      <div
        className={cn(
          "relative transition-transform duration-150 hover:scale-110",
          highlight.selectedNodeId === id && "scale-110",
        )}
      >
        <Avatar
          name={data.displayName}
          url={data.avatarUrl}
          size="12"
          className={cn(
            "pointer-events-auto cursor-pointer border-2 [clip-path:circle()]",
            data.emphasized && EMPHASIZED_AVATAR,
            isLit ? "border-success" : data.emphasized ? "border-primary" : "border-border",
          )}
        />
        {/* A canvas-colored wash over the opaque avatar, so dimming never shows
            the edges behind it. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-full bg-canvas transition-opacity duration-150"
          style={{ opacity: isDimmed ? 1 - DIM_KEEP : 0 }}
        />
      </div>
      {/* Kept mounted at opacity 0 so the node's height never shifts as names
          appear. A canvas-colored halo keeps the name readable over the edge
          lines. The halo is a stroked duplicate under the fill text:
          -webkit-text-stroke on the text itself paints over the fill, and
          paint-order:stroke on HTML text needs Chrome 123+ (older Chromes
          rendered the names invisible). */}
      <div
        aria-hidden={!isLabeled}
        className="pointer-events-none relative max-w-[8rem] text-sm font-medium transition-opacity duration-150"
        style={{ opacity: isLabeled ? 1 : 0 }}
      >
        <span aria-hidden className="absolute inset-0 truncate" style={{ WebkitTextStroke: "3px var(--color-canvas)" }}>
          {label}
        </span>
        {/* relative so the fill paints above the positioned halo (DOM order). */}
        <span className="relative block truncate">{label}</span>
      </div>
    </div>
  );
}

export const nodeTypes = { member: MemberNode };

// What the edge numbers do. A number shows when its edge is hovered, selected or
// on the lit path.
export type EdgeInteraction = {
  openEdge: (edge: EdgeData) => void;
  shownEdgeIds: ReadonlySet<string>;
  previewEdge: (id: string) => void;
  endPreviewSoon: () => void;
};
export const EdgeInteractionContext = createContext<EdgeInteraction | null>(null);

// A straight edge with a round HTML number at its midpoint. Straight, because
// bezier edges between two top handles arc, putting the midpoint off the line.
// A hidden number lets pointer events fall through to the line. One that can't be
// clicked isn't `disabled`, since React sends a disabled button no pointer events
// and pointing at it has to hold the preview open.
function NumberedEdge({ id, sourceX, sourceY, targetX, targetY, style, data }: EdgeProps<Edge<EdgeData>>) {
  const [edgePath, labelX, labelY] = getStraightPath({ sourceX, sourceY, targetX, targetY });
  const interaction = useContext(EdgeInteractionContext);
  const isClickable = data?.isOutgoing === true && interaction !== null;
  const isVisible = interaction?.shownEdgeIds.has(id) === true;
  return (
    <>
      <BaseEdge id={id} path={edgePath} style={style} />
      <EdgeLabelRenderer>
        <button
          type="button"
          onClick={isClickable ? () => interaction.openEdge(data) : undefined}
          onMouseEnter={() => interaction?.previewEdge(id)}
          onMouseLeave={() => interaction?.endPreviewSoon()}
          aria-hidden={!isVisible}
          tabIndex={isVisible && isClickable ? 0 : -1}
          aria-label={isClickable ? `Adjust your relationship with ${data.relateeName ?? "this member"}` : undefined}
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            zIndex: isVisible ? Z.edgeNumber : undefined,
          }}
          className={cn(
            "flex h-5 w-5 items-center justify-center rounded-full bg-canvas/80 text-xs font-semibold text-canvas-foreground transition-opacity duration-150",
            isVisible ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0",
            isClickable ? "cursor-pointer hover:bg-canvas" : "cursor-default",
          )}
        >
          {data?.value}
        </button>
      </EdgeLabelRenderer>
    </>
  );
}

export const edgeTypes = { numbered: NumberedEdge };
