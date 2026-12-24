import type { Edge, Node } from "@xyflow/react";
import type { ComponentType, ReactNode } from "react";

// xyflow for tests of a map. Draws our real node and edge components and passes
// pointer events to the handlers the way xyflow does, without its measuring. Use
// with vi.mock("@xyflow/react", () => import("./fakes/xyflow")).

// What the canvas needs of the browser and jsdom lacks: an observer to call, and
// a measured width, without which useCanvasBox holds the canvas back.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, value: 1000 });

type Fake = {
  nodes: Node[];
  edges: Edge[];
  nodeTypes: Record<string, ComponentType<Record<string, unknown>>>;
  edgeTypes: Record<string, ComponentType<Record<string, unknown>>>;
  children?: ReactNode;
  onPaneClick?: (e: unknown) => void;
} & Partial<
  Record<
    `on${"Node" | "Edge"}${"Click" | "MouseEnter" | "MouseLeave" | "DoubleClick"}`,
    (e: unknown, x: unknown) => void
  >
>;

export const ReactFlow = (p: Fake) => (
  <div>
    <button type="button" onClick={p.onPaneClick}>
      pane
    </button>
    {p.nodes.map((n) => {
      const NodeView = p.nodeTypes[n.type as string];
      return (
        // biome-ignore lint/a11y/noStaticElementInteractions: xyflow's own wrapper is a div too
        // biome-ignore lint/a11y/useKeyWithClickEvents: see above
        <div
          key={n.id}
          data-testid={`node-${n.id}`}
          data-z={n.zIndex ?? 0}
          onClick={(e) => p.onNodeClick?.(e, n)}
          onDoubleClick={(e) => p.onNodeDoubleClick?.(e, n)}
          onMouseEnter={(e) => p.onNodeMouseEnter?.(e, n)}
          onMouseLeave={(e) => p.onNodeMouseLeave?.(e, n)}
        >
          <NodeView id={n.id} data={n.data} />
        </div>
      );
    })}
    {p.edges.map((e) => {
      const EdgeView = p.edgeTypes[e.type as string];
      return (
        <div key={e.id}>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: xyflow's edge is an SVG group */}
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: see above */}
          <div
            data-testid={`edge-${e.id}`}
            data-z={e.zIndex ?? 0}
            data-stroke={String(e.style?.stroke)}
            onClick={(ev) => p.onEdgeClick?.(ev, e)}
            onMouseEnter={(ev) => p.onEdgeMouseEnter?.(ev, e)}
            onMouseLeave={(ev) => p.onEdgeMouseLeave?.(ev, e)}
          />
          <EdgeView {...e} />
        </div>
      );
    })}
    {p.children}
  </div>
);
export const Panel = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
export const EdgeLabelRenderer = ({ children }: { children?: ReactNode }) => <>{children}</>;
export const Controls = () => null;
export const Handle = () => null;
export const BaseEdge = () => null;
export const getStraightPath = () => ["", 0, 0];
export const Position = { Top: "top" };
