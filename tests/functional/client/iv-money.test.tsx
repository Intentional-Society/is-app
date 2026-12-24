import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { TreasuryFlowBreakdown } from "@/components/iv/treasury/treasury-flow-breakdown";
import { formatMoney } from "@/lib/iv/money";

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
