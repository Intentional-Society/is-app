import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

vi.mock("@/lib/api", () => ({
  apiClient: {
    api: {
      iv: {
        activity: { $get: vi.fn() },
        portal: { dashboard: { $patch: vi.fn() } },
      },
    },
  },
}));

import { DashboardCustomizer } from "@/components/iv/dashboard-customizer";
import { ActivityFeedWidget } from "@/components/iv/widgets/activity-feed-widget";
import { apiClient } from "@/lib/api";
import { IV_ACTIVITY_SOURCES, type IVActivityItem } from "@/lib/iv/types";
import type { IVWidgetInstance } from "@/lib/iv/widgets";

import { renderWithQuery, reply } from "./helpers";

const $activity = vi.mocked(apiClient.api.iv.activity.$get);
const $saveDashboard = vi.mocked(apiClient.api.iv.portal.dashboard.$patch);

const makeItem = (n: number): IVActivityItem => ({
  id: `comment_posted:${n}`,
  source: "comment_posted",
  occurredAt: new Date(Date.UTC(2026, 1, 28) - n * 60_000).toISOString(),
  actor: { id: `p${n}`, displayName: `Person ${n}`, slug: null },
  verb: "commented on",
  target: { label: `Venture ${n}`, href: `/iv/ventures/v${n}` },
});

const page = (items: IVActivityItem[], nextCursor: string | null) => reply({ items, nextCursor });

const feedWidget = (config: IVWidgetInstance<"activity_feed">["config"] = {}) =>
  ({ id: "feed", type: "activity_feed", title: "Activity Feed", config }) as IVWidgetInstance<"activity_feed">;

describe("ActivityFeedWidget", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows three items, then 20 more on request", async () => {
    $activity.mockResolvedValueOnce(page([0, 1, 2].map(makeItem), "c1")).mockResolvedValueOnce(
      page(
        Array.from({ length: 20 }, (_, n) => makeItem(n + 3)),
        null,
      ),
    );

    renderWithQuery(<ActivityFeedWidget widget={feedWidget()} context={{}} />);

    const list = await screen.findByRole("list", { name: "Recent activity" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("link", { name: "Person 0" })).toHaveAttribute("href", "/members/p0");
    expect(screen.getByRole("link", { name: "Venture 0" })).toHaveAttribute("href", "/iv/ventures/v0");
    expect($activity).toHaveBeenLastCalledWith({ query: { limit: "3" } });

    fireEvent.click(screen.getByRole("button", { name: "Show 20 more" }));
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(23));
    expect($activity).toHaveBeenLastCalledWith({ query: { limit: "20", before: "c1" } });
    expect(screen.queryByRole("button", { name: "Show 20 more" })).not.toBeInTheDocument();
  });

  it("keeps what is on screen when the next page fails", async () => {
    $activity
      .mockResolvedValueOnce(page([0, 1, 2].map(makeItem), "c1"))
      .mockResolvedValue(reply({ error: "boom" }, 500));
    renderWithQuery(<ActivityFeedWidget widget={feedWidget()} context={{}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Show 20 more" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Show 20 more" })).toBeEnabled();
  });

  it("asks only for the chosen sources and links to them", async () => {
    $activity.mockResolvedValueOnce(page([makeItem(0)], null));
    renderWithQuery(
      <ActivityFeedWidget widget={feedWidget({ sources: ["decision_recorded", "comment_posted"] })} context={{}} />,
    );
    await screen.findByRole("list", { name: "Recent activity" });
    // Sent in the registry's order, whatever order the config holds.
    expect($activity).toHaveBeenLastCalledWith({
      query: { sources: "comment_posted,decision_recorded", limit: "3" },
    });
    expect(screen.getByRole("link", { name: "See all activity" })).toHaveAttribute(
      "href",
      "/iv/activity?sources=comment_posted,decision_recorded",
    );
  });

  it("shows the empty state and recovers from an error", async () => {
    $activity.mockResolvedValueOnce(reply({ error: "boom" }, 500));
    $activity.mockResolvedValueOnce(page([], null));
    renderWithQuery(<ActivityFeedWidget widget={feedWidget()} context={{}} />);

    expect(await screen.findByText("boom")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No activity yet.")).toBeInTheDocument();
  });
});

describe("DashboardCustomizer activity sources", () => {
  beforeEach(() => vi.clearAllMocks());

  const openCustomizer = (widgets: IVWidgetInstance[]) => {
    render(<DashboardCustomizer initialWidgets={widgets} />);
    fireEvent.click(screen.getByRole("button", { name: /Customize Dashboard/ }));
  };

  it("lists every source, ticked by default, and saves the narrowed choice", async () => {
    $saveDashboard.mockResolvedValue(reply({ widgets: [] }));
    openCustomizer([feedWidget()]);

    const boxes = within(screen.getByRole("group", { name: "Show activity from" })).getAllByRole("checkbox");
    expect(boxes).toHaveLength(IV_ACTIVITY_SOURCES.length);
    for (const box of boxes) expect(box).toBeChecked();

    fireEvent.click(screen.getByRole("checkbox", { name: "Page edits" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Dashboard" }));

    await waitFor(() => expect($saveDashboard).toHaveBeenCalled());
    const saved = $saveDashboard.mock.calls[0][0] as { json: { widgets: IVWidgetInstance[] } };
    expect(saved.json.widgets[0].config).toEqual({
      sources: IV_ACTIVITY_SOURCES.filter((s) => s !== "entity_updated"),
    });
  });

  it("won't save a feed with no sources ticked", () => {
    openCustomizer([feedWidget({ sources: ["comment_posted"] })]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Comments" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Dashboard" }));

    expect(screen.getByText("Tick at least one activity source, or remove the Activity Feed.")).toBeInTheDocument();
    expect($saveDashboard).not.toHaveBeenCalled();
  });
});
