import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  apiClient: { api: { iv: { treasury: { transactions: { $post: vi.fn() } } } } },
}));
vi.mock("@/components/member-typeahead", () => ({ MemberTypeahead: () => null }));

import { RecordTransactionDialog } from "@/components/iv/treasury/record-transaction-dialog";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply } from "./helpers";

const $post = vi.mocked(apiClient.api.iv.treasury.transactions.$post);
const open = () => {
  renderWithQuery(<RecordTransactionDialog entities={[]} />);
  fireEvent.click(screen.getByRole("button", { name: "Record Ledger Entry" }));
};
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save Entry" }));

beforeEach(() => {
  vi.resetAllMocks();
  $post.mockResolvedValue(reply({ transaction: {} }, 201));
});
afterEach(() => vi.useRealTimers());

it("refuses an amount or a currency the ledger can't hold", () => {
  open();
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "12.345" } });
  save();
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a positive amount");
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "12.34" } });
  fireEvent.change(screen.getByLabelText("Currency"), { target: { value: "$" } });
  save();
  expect(screen.getByRole("alert")).toHaveTextContent("Currency must be");
  expect($post).not.toHaveBeenCalled();
});

it("follows the type for whether money moved, and sends the entry", async () => {
  open();
  fireEvent.change(screen.getByLabelText("Transaction Type"), { target: { value: "conceptual_allocation" } });
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: " 50 " } });
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-03-04" } });
  save();
  await waitFor(() => expect($post).toHaveBeenCalledOnce());
  expect($post.mock.calls[0][0].json).toMatchObject({
    transactionType: "conceptual_allocation",
    isPhysicalMovement: false,
    amount: "50",
    currency: "USD",
    occurredAt: "2026-03-04T12:00:00.000Z",
  });
});

// Late evening is already tomorrow in UTC, west of it. (Passes trivially where
// the test machine runs on UTC.)
it("starts on the member's own date", () => {
  vi.useFakeTimers({ now: new Date(2026, 0, 15, 23, 30), toFake: ["Date"] });
  open();
  expect(screen.getByLabelText("Date")).toHaveValue("2026-01-15");
});
