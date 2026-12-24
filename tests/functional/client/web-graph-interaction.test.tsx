import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { Edge, Node } from "@xyflow/react";
import type { ComponentType, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api", () => ({
  apiClient: { api: { relations: { subgraph: { $get: vi.fn() } } } },
}));

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
// useCanvasBox mounts the canvas only once it has measured a width.
Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, value: 1000 });

// Inert: the seeded positions are enough, and no ticks run.
vi.mock("d3-force", () => {
  const chain: Record<string, unknown> = new Proxy({}, { get: () => () => chain });
  return {
    forceSimulation: () => chain,
    forceManyBody: () => chain,
    forceLink: () => chain,
    forceCollide: () => chain,
  };
});

// A stand-in for xyflow that draws our real node and edge components and passes
// pointer events to the handlers the way xyflow does, without its measuring.
type Fake = {
  nodes: Node[];
  edges: Edge[];
  nodeTypes: Record<string, ComponentType<Record<string, unknown>>>;
  edgeTypes: Record<string, ComponentType<Record<string, unknown>>>;
  children?: ReactNode;
  onPaneClick?: (e: unknown) => void;
} & Record<
  `on${"Node" | "Edge"}${"Click" | "MouseEnter" | "MouseLeave" | "DoubleClick"}`,
  (e: unknown, x: unknown) => void
>;

vi.mock("@xyflow/react", () => ({
  ReactFlow: (p: Fake) => (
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
            onClick={(e) => p.onNodeClick(e, n)}
            onDoubleClick={(e) => p.onNodeDoubleClick(e, n)}
            onMouseEnter={(e) => p.onNodeMouseEnter(e, n)}
            onMouseLeave={(e) => p.onNodeMouseLeave(e, n)}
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
              onClick={(ev) => p.onEdgeClick(ev, e)}
              onMouseEnter={(ev) => p.onEdgeMouseEnter(ev, e)}
              onMouseLeave={(ev) => p.onEdgeMouseLeave(ev, e)}
            />
            <EdgeView {...e} />
          </div>
        );
      })}
      {p.children}
    </div>
  ),
  Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Controls: () => null,
  Handle: () => null,
  BaseEdge: () => null,
  EdgeLabelRenderer: ({ children }: { children?: ReactNode }) => <>{children}</>,
  getStraightPath: () => ["", 0, 0],
  Position: { Top: "top" },
}));

import { WebGraph } from "@/app/myweb/web-graph";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply } from "./helpers";

// me ─3→ ada ─2→ bea, and cal ─4→ me: an outgoing, a second-hop and an incoming
// edge, seen from me.
const member = (id: string) => ({ id, slug: `${id}-slug`, displayName: id.toUpperCase(), avatarUrl: null });
const WEB = {
  centerId: "me",
  nodes: ["me", "ada", "bea", "cal"].map(member),
  edges: [
    { relatorId: "me", relateeId: "ada", value: 3 },
    { relatorId: "ada", relateeId: "bea", value: 2 },
    { relatorId: "cal", relateeId: "me", value: 4 },
  ],
};

const onOpenRelating = vi.fn();
const node = (id: string) => screen.getByTestId(`node-${id}`);
const edge = (id: string) => screen.getByTestId(`edge-${id}`);
const z = (el: HTMLElement) => Number(el.dataset.z);

// The names and edge numbers showing now. Both stay mounted while hidden.
const shownNames = () =>
  ["me", "ada", "bea", "cal"].filter((id) => node(id).querySelector('[aria-hidden="false"]') !== null);
const shownNumbers = () =>
  screen
    .getAllByRole("button", { hidden: true })
    .filter((b) => /^[1-4]$/.test(b.textContent ?? "") && b.getAttribute("aria-hidden") === "false")
    .map((b) => b.textContent)
    .sort();
const isLit = (id: string) => edge(id).dataset.stroke === "var(--color-success)";
const isDimmed = (id: string) => edge(id).dataset.stroke?.startsWith("color-mix") === true;

beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.mocked(apiClient.api.relations.subgraph.$get).mockResolvedValue(reply(WEB));
  renderWithQuery(
    <WebGraph
      expanded
      onOpenRelating={onOpenRelating}
      onReplayTour={vi.fn()}
      mode="view"
      onEdit={vi.fn()}
      onDone={vi.fn()}
      donePending={false}
      doneError={false}
    />,
  );
  await screen.findByTestId("node-me");
});

describe("hovering", () => {
  it("shows a node's name and lifts it while the pointer is on it", () => {
    expect(shownNames()).toEqual([]);
    fireEvent.mouseEnter(node("bea"));
    expect(shownNames()).toEqual(["bea"]);
    expect(z(node("bea"))).toBeGreaterThan(z(node("ada")));
    fireEvent.mouseLeave(node("bea"));
    expect(shownNames()).toEqual([]);
  });

  it("shows an edge's number and both names, and hides them a moment after leaving", () => {
    vi.useFakeTimers();
    fireEvent.mouseEnter(edge("me->ada"));
    expect(shownNumbers()).toEqual(["3"]);
    expect(shownNames()).toEqual(["me", "ada"]);
    expect(z(node("ada"))).toBeGreaterThan(z(edge("me->ada")));

    // The pause lets the pointer reach the number, which holds the preview open.
    fireEvent.mouseLeave(edge("me->ada"));
    fireEvent.mouseEnter(screen.getByRole("button", { name: "Adjust your relationship with ADA" }));
    act(() => vi.advanceTimersByTime(1000));
    expect(shownNumbers()).toEqual(["3"]);

    fireEvent.mouseLeave(screen.getByRole("button", { name: "Adjust your relationship with ADA" }));
    act(() => vi.advanceTimersByTime(1000));
    expect(shownNumbers()).toEqual([]);
    vi.useRealTimers();
  });
});

describe("clicking an edge", () => {
  it("keeps its number up and turns previews off until a click elsewhere", () => {
    fireEvent.click(edge("me->ada"));
    fireEvent.mouseEnter(edge("ada->bea"));
    expect(shownNumbers()).toEqual(["3"]);
    expect(shownNames()).toEqual(["me", "ada"]);

    fireEvent.click(screen.getByText("pane"));
    expect(shownNumbers()).toEqual([]);
    fireEvent.mouseEnter(edge("ada->bea"));
    expect(shownNumbers()).toEqual(["2"]);
  });

  it("leaves the edge and its members on top while the pointer is still there", () => {
    fireEvent.mouseEnter(edge("me->ada"));
    const lifted = [z(edge("me->ada")), z(node("ada"))];
    fireEvent.click(edge("me->ada"));
    expect([z(edge("me->ada")), z(node("ada"))]).toEqual(lifted);
  });

  it("opens the relating dialog on a second click, for your own relationships only", () => {
    fireEvent.click(edge("me->ada"));
    expect(onOpenRelating).not.toHaveBeenCalled();
    fireEvent.click(edge("me->ada"));
    expect(onOpenRelating).toHaveBeenCalledExactlyOnceWith({ id: "ada", displayName: "ADA", currentValue: 3 });

    fireEvent.click(edge("cal->me"));
    fireEvent.click(edge("cal->me"));
    expect(onOpenRelating).toHaveBeenCalledOnce();
  });

  it("opens the dialog from the number too, which Tab reaches only while it shows", () => {
    const number = screen.getByText("3", { selector: "button[aria-hidden]" });
    expect(number).toHaveAttribute("tabindex", "-1");
    fireEvent.click(edge("me->ada"));
    expect(number).toHaveAttribute("tabindex", "0");
    fireEvent.click(screen.getByRole("button", { name: "Adjust your relationship with ADA" }));
    expect(onOpenRelating).toHaveBeenCalledExactlyOnceWith({ id: "ada", displayName: "ADA", currentValue: 3 });
  });
});

describe("clicking a node", () => {
  it("lights the path back to you, numbers and names included, and dims the rest", () => {
    fireEvent.click(node("bea"));
    expect([isLit("ada->bea"), isLit("me->ada"), isLit("cal->me")]).toEqual([true, true, false]);
    expect([isDimmed("me->ada"), isDimmed("cal->me")]).toEqual([false, true]);
    expect(shownNumbers()).toEqual(["2", "3"]);
    expect(shownNames()).toEqual(["me", "ada", "bea"]);
    expect(z(node("ada"))).toBeGreaterThan(z(node("cal")));
  });

  it("turns off on a second click", () => {
    fireEvent.click(node("bea"));
    fireEvent.click(node("bea"));
    expect(shownNames()).toEqual([]);
    expect([isLit("me->ada"), isDimmed("cal->me")]).toEqual([false, false]);
  });

  it("replaces an edge selection, and an edge click replaces it", () => {
    fireEvent.click(edge("cal->me"));
    fireEvent.click(node("ada"));
    expect(shownNumbers()).toEqual(["3"]);

    fireEvent.click(edge("cal->me"));
    expect(shownNumbers()).toEqual(["4"]);
    expect(isLit("me->ada")).toBe(false);
  });

  it("opens the member's profile on a double click", () => {
    fireEvent.doubleClick(node("ada"));
    expect(router.push).toHaveBeenCalledWith("/members/ada-slug");
  });
});

describe("hiding what is selected", () => {
  // Turning a depth off takes its members and edges out of the web.
  const hideSecondDegree = () => fireEvent.click(screen.getByRole("button", { name: "Depth 2: Friend" }));

  it("stops dimming the rest when the selected member leaves the map", async () => {
    fireEvent.click(node("bea"));
    expect(isDimmed("cal->me")).toBe(true);
    hideSecondDegree();
    await waitFor(() => expect(screen.queryByTestId("node-bea")).toBeNull());
    expect(isDimmed("cal->me")).toBe(false);
  });

  it("previews edges again when the selected edge leaves the map", async () => {
    fireEvent.click(edge("ada->bea"));
    hideSecondDegree();
    await waitFor(() => expect(screen.queryByTestId("edge-ada->bea")).toBeNull());
    fireEvent.mouseEnter(edge("me->ada"));
    expect(shownNumbers()).toEqual(["3"]);
  });
});
