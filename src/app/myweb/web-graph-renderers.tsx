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
import { isRelationValue } from "@/lib/relation-value";

import type { RelatingTarget } from "./relating-dialog";
import { DIM_KEEP, EDGE_LABEL_Z } from "./web-graph-selection";

// The custom ReactFlow node and edge. Each reads selection and hover state from
// a context, keeping it out of the node/edge data and the memos that build them.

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

// See WebGraphCanvasProps for what each field means.
export type NodeInteraction = {
  litNodeIds: ReadonlySet<string>;
  dimUnlit: boolean;
  selectedNodeId: string | null;
  labeledNodeIds: ReadonlySet<string>;
  viewerCueNodeId: string | null;
};
export const NodeInteractionContext = createContext<NodeInteraction | null>(null);

function MemberNode({ id, data }: NodeProps<Node<MemberNodeData>>) {
  const selection = useContext(NodeInteractionContext);
  const isSelected = selection?.selectedNodeId === id;
  const isViewer = selection?.viewerCueNodeId === id;
  const labeled = selection?.labeledNodeIds.has(id) === true;
  const isDimmed = selection?.dimUnlit === true && !selection.litNodeIds.has(id);
  const onLitPath = selection?.litNodeIds.has(id) === true;
  const borderClass = onLitPath ? "border-success" : data.emphasized ? "border-primary" : "border-border";
  // 1.18× the regular h-12, which no Tailwind spacing step matches.
  const sizeClass = data.emphasized ? "h-[3.54rem] w-[3.54rem]" : "h-12 w-12";
  return (
    // Only the Avatar takes clicks; the name and the corners around the round
    // avatar are inert.
    <div className="pointer-events-none flex flex-col items-center gap-1">
      <Handle type="target" position={Position.Top} style={HANDLE_STYLE} />
      <Handle type="source" position={Position.Top} style={HANDLE_STYLE} />
      {/* One box, so the avatar and its dim wash scale together. */}
      <div className={`relative transition-transform duration-150 hover:scale-110 ${isSelected ? "scale-110" : ""}`}>
        <Avatar
          name={data.displayName}
          url={data.avatarUrl}
          className={`pointer-events-auto flex cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 [clip-path:circle()] ${sizeClass} ${borderClass} bg-muted text-base font-semibold text-muted-foreground`}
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
        aria-hidden={!labeled}
        className="pointer-events-none relative max-w-[8rem] text-sm font-medium transition-opacity duration-150"
        style={{ opacity: labeled ? 1 : 0 }}
      >
        <span aria-hidden className="absolute inset-0 truncate" style={{ WebkitTextStroke: "3px var(--color-canvas)" }}>
          {isViewer ? "You" : (data.displayName ?? "—")}
        </span>
        {/* relative so the fill paints above the positioned halo (DOM order). */}
        <span className="relative block truncate">{isViewer ? "You" : (data.displayName ?? "—")}</span>
      </div>
    </div>
  );
}

export const nodeTypes = { member: MemberNode };

// A number shows when its edge is hovered, selected or on the lit path.
export type EdgeInteraction = {
  openRelating: (target: RelatingTarget) => void;
  hoverEdgeId: string | null;
  selectedEdgeId: string | null;
  litEdgeIds: ReadonlySet<string>;
  previewEdge: (id: string) => void;
  endPreviewSoon: () => void;
};
export const EdgeInteractionContext = createContext<EdgeInteraction | null>(null);

// A straight edge with a round HTML number at its midpoint. Straight, because
// bezier edges between two top handles arc, putting the midpoint off the line.
// A hidden number lets pointer events fall through to the line.
function NumberedEdge({ id, sourceX, sourceY, targetX, targetY, style, data }: EdgeProps<Edge<EdgeData>>) {
  const [edgePath, labelX, labelY] = getStraightPath({ sourceX, sourceY, targetX, targetY });
  const interaction = useContext(EdgeInteractionContext);
  const isClickable = data?.isOutgoing === true && interaction !== null;
  const isVisible =
    interaction !== null &&
    (interaction.hoverEdgeId === id || interaction.selectedEdgeId === id || interaction.litEdgeIds.has(id));
  const handleClick = isClickable
    ? () =>
        interaction?.openRelating({
          id: data.relateeId,
          displayName: data.relateeName,
          currentValue: isRelationValue(data.value) ? data.value : null,
        })
    : undefined;
  return (
    <>
      <BaseEdge id={id} path={edgePath} style={style} />
      <EdgeLabelRenderer>
        <button
          type="button"
          onClick={handleClick}
          onMouseEnter={() => interaction?.previewEdge(id)}
          onMouseLeave={() => interaction?.endPreviewSoon()}
          disabled={!isClickable}
          aria-hidden={!isVisible}
          aria-label={isClickable ? "Adjust this relationship" : undefined}
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            zIndex: isVisible ? EDGE_LABEL_Z : undefined,
          }}
          className={`flex h-5 w-5 items-center justify-center rounded-full bg-canvas/80 text-xs font-semibold text-canvas-foreground transition-opacity duration-150 ${
            isVisible ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
          } ${isClickable ? "cursor-pointer hover:bg-canvas" : "cursor-default"}`}
        >
          {data?.value}
        </button>
      </EdgeLabelRenderer>
    </>
  );
}

export const edgeTypes = { numbered: NumberedEdge };
