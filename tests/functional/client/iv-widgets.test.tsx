import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { WidgetRenderer } from "@/components/iv/widget-renderer";
import type { IVWidgetInstance } from "@/lib/iv/widgets";

describe("IV WidgetRenderer", () => {
  it("renders registered widgets cleanly with no console errors", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const widgets: IVWidgetInstance[] = [
      {
        id: "w-glance",
        type: "at_a_glance",
        title: "At a Glance",
        config: { showFinancials: true },
      },
      {
        id: "w-fin",
        type: "financial_summary",
        title: "Fund Balance",
        config: { showBreakdownBars: true },
      },
      {
        id: "w-kanban",
        type: "kanban_board",
        title: "Board",
        config: {
          columns: [
            { id: "todo", title: "To Do", items: [{ id: "1", title: "Draft thesis" }] },
            { id: "doing", title: "In Progress", items: [] },
            { id: "done", title: "Done", items: [] },
          ],
        },
      },
      {
        id: "w-offers",
        type: "offers_needs_stub",
        title: "Offers & Needs",
        config: {},
      },
    ];

    render(
      <WidgetRenderer
        widgets={widgets}
        context={{
          stats: {
            activeMembers: 12,
            fundsCount: 2,
            activeFundsCount: 1,
            venturesCount: 5,
            internalVenturesCount: 3,
            externalProjectsCount: 2,
            seekingFundingCount: 2,
            totalCommitted: 40000,
            totalAllocated: 12000,
            totalDisbursed: 6000,
          },
        }}
      />,
    );

    expect(screen.getByText("At a Glance")).toBeVisible();
    expect(screen.getByText("12")).toBeVisible();
    expect(screen.getByText("Fund Balance")).toBeVisible();
    expect(screen.getByText("Draft thesis")).toBeVisible();
    expect(screen.getByRole("link", { name: /Open Wishes/ })).toHaveAttribute("href", "/wishes");
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });
});
