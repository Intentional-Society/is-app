import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { CirclePackingMap } from "@/components/iv/circle-packing-map";
import { TreasuryFlowBreakdown } from "@/components/iv/treasury/treasury-flow-breakdown";
import { formatMoney, isAmount } from "@/lib/iv/money";
import type { IVEntitySummary } from "@/lib/iv/types";

it("formats whole amounts, cents, and currencies Intl doesn't know", () => {
  expect(formatMoney(1200.5)).toBe("$1,201");
  expect(formatMoney(1200.5, "usd", { cents: true })).toBe("$1,200.50");
  expect(formatMoney(1200, "EUR")).toBe("€1,200");
  expect(formatMoney(1200.5, "USDC", { cents: true })).toBe("USDC 1,200.50");
});

it("draws Treasury for an account in a currency Intl doesn't know", () => {
  render(
    <TreasuryFlowBreakdown
      totalInflows={0}
      totalConceptualAllocated={0}
      physicalBalance={0}
      custodialAccounts={[
        {
          label: "Wallet",
          currency: "USDC",
          inflows: 50,
          disbursements: 0,
          returned: 0,
          transfers: 0,
          netBalance: 50,
          transactionCount: 1,
        },
      ]}
      fundFlows={[]}
    />,
  );
  expect(screen.getAllByText("USDC 50.00").length).toBeGreaterThan(0);
});

it("shows a fund's total in the fund's own currency on the dashboard map", () => {
  const fund = {
    id: "f1",
    entityType: "fund",
    slug: "euro",
    title: "Euro Fund",
    subtitleOrThesis: null,
    coverImageUrl: null,
    themeColor: null,
    stage: "active",
    affiliation: "internal_iv",
    access: { audience: "program", entityIds: [] },
    metadata: {},
    financials: { committed: 9000, allocated: 0, disbursed: 0, remaining: 9000, targetAmount: null, currency: "EUR" },
    memberCount: 1,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  } satisfies IVEntitySummary;
  render(<CirclePackingMap entities={[fund]} />);
  fireEvent.mouseEnter(screen.getByRole("link", { name: /Euro Fund/ }));
  expect(screen.getByText(/€9,000 committed/)).toBeInTheDocument();
});

it("takes only amounts the ledger's column can hold", () => {
  expect(["0", "15000", "12.5", " 7.25 ", "999999999999.99"].filter((amount) => !isAmount(amount))).toEqual([]);
  expect(["", "-1", "1.234", "1,000", "1e3", "1000000000000"].filter(isAmount)).toEqual([]);
});
