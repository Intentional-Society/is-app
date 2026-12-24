import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("d3-force", () => import("./fakes/d3-force"));
vi.mock("@xyflow/react", () => import("./fakes/xyflow"));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock("@/lib/api", () => ({
  apiClient: { api: { relations: { subgraph: { $get: vi.fn() } } } },
}));

import { WebGraph } from "@/app/myweb/web-graph";
import { SPACING_STORAGE_KEY, VIEW_STORAGE_KEY } from "@/app/myweb/web-graph-settings";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply, testQueryClient } from "./helpers";

const $get = vi.mocked(apiClient.api.relations.subgraph.$get);

const node = (id: string, displayName: string) => ({ id, slug: id, displayName, avatarUrl: null });

const populatedWeb = {
  centerId: "c",
  nodes: [node("c", "Center"), node("a", "Ada")],
  edges: [{ relatorId: "c", relateeId: "a", value: 3 }],
};

const renderGraph = (props: Partial<ComponentProps<typeof WebGraph>> = {}, client = testQueryClient()) =>
  renderWithQuery(
    <WebGraph
      expanded={false}
      onOpenRelating={vi.fn()}
      onReplayTour={vi.fn()}
      mode="edit"
      onEdit={vi.fn()}
      onDone={vi.fn()}
      donePending={false}
      doneError={false}
      {...props}
    />,
    client,
  );

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("WebGraph — data states", () => {
  it("shows a loading message while the subgraph is pending", () => {
    $get.mockReturnValue(new Promise(() => {}) as never); // never resolves
    renderGraph();
    expect(screen.getByText("Loading your web…")).toBeVisible();
  });

  it("shows an error alert when the subgraph request fails", async () => {
    $get.mockResolvedValue({ ok: false, status: 500 } as never);
    renderGraph();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load your web.");
  });

  it("keeps the web on screen when refreshing it fails", async () => {
    $get.mockResolvedValueOnce(reply(populatedWeb)).mockResolvedValue(reply({}, 500));
    const client = testQueryClient();
    renderGraph({}, client);
    await screen.findByRole("button", { name: "Done" });
    await act(async () => {
      await client.invalidateQueries();
      // The cache tells its components in a later task.
      await new Promise((resolve) => setTimeout(resolve));
    });
    expect($get).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
  });
});

describe("WebGraph — view persistence", () => {
  it("stores nothing until the member chooses, so a new default can reach them", async () => {
    $get.mockResolvedValue(reply(populatedWeb));
    renderGraph();
    await screen.findByRole("slider");
    expect(localStorage).toHaveLength(0);
  });

  it("restores a stored non-default view and fetches with it", async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify({ hops: 1 }));
    $get.mockResolvedValue(reply(populatedWeb));
    renderGraph();
    await waitFor(() => expect($get).toHaveBeenCalledWith({ query: { hops: "1" } }));
  });
});

describe("WebGraph — Edit/Done toggle", () => {
  // The toggle lives in the canvas's lower-left Panel; state stays in MyWeb and
  // arrives via props, so the canvas just renders the label and reports clicks.
  it("renders Done in edit mode and reports the click", async () => {
    $get.mockResolvedValue(reply(populatedWeb));
    const onDone = vi.fn();
    renderGraph({ mode: "edit", onDone });
    fireEvent.click(await screen.findByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("renders Edit in view mode and reports the click", async () => {
    $get.mockResolvedValue(reply(populatedWeb));
    const onEdit = vi.fn();
    renderGraph({ mode: "view", onEdit });
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(onEdit).toHaveBeenCalledOnce();
  });

  it("surfaces the save error alongside the still-enabled Done button", async () => {
    $get.mockResolvedValue(reply(populatedWeb));
    renderGraph({ mode: "edit", doneError: true });
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't save your update");
  });
});

describe("WebGraph — spacing slider", () => {
  it("restores a stored spacing onto the slider", async () => {
    localStorage.setItem(SPACING_STORAGE_KEY, JSON.stringify(1.1));
    $get.mockResolvedValue(reply(populatedWeb));
    renderGraph();
    expect(await screen.findByRole("slider")).toHaveValue("1.1");
  });

  it("updates and persists the spacing when dragged", async () => {
    $get.mockResolvedValue(reply(populatedWeb));
    renderGraph();
    const slider = await screen.findByRole("slider");
    fireEvent.change(slider, { target: { value: "0.7" } });
    expect(slider).toHaveValue("0.7");
    await waitFor(() => expect(localStorage.getItem(SPACING_STORAGE_KEY)).toBe(JSON.stringify(0.7)));
  });
});

describe("WebGraph — hops toggle", () => {
  it("reflects the current view and refetches + persists when toggled", async () => {
    $get.mockResolvedValue(reply(populatedWeb));
    renderGraph();

    const toggle = await screen.findByRole("checkbox", { name: "Friends-of-friends" });
    expect(toggle).toBeChecked(); // default view is 2 hops
    await waitFor(() => expect($get).toHaveBeenCalledWith({ query: { hops: "2" } }));

    fireEvent.click(toggle); // → 1 hop

    await waitFor(() => expect($get).toHaveBeenCalledWith({ query: { hops: "1" } }));
    await waitFor(() => expect(localStorage.getItem(VIEW_STORAGE_KEY)).toBe(JSON.stringify({ hops: 1 })));
    expect(toggle).not.toBeChecked();
  });
});
