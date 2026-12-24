import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => {
  const relations = { $post: vi.fn(), ":relationId": { $patch: vi.fn() } };
  return { apiClient: { api: { iv: { entities: { ":slug": { relations } } } } } };
});

import { FundProposalsPanel } from "@/components/iv/funds/fund-proposals-panel";
import { apiClient } from "@/lib/api";
import type { IVEntityDetail, IVEntityRelationDetail, IVEntitySummary } from "@/lib/iv/types";

import { reply } from "./helpers";

const relationsApi = apiClient.api.iv.entities[":slug"].relations;
const $propose = vi.mocked(relationsApi.$post);
const $decide = vi.mocked(relationsApi[":relationId"].$patch);
const onRefresh = vi.fn();

const proposal = (over: Partial<IVEntityRelationDetail> = {}): IVEntityRelationDetail => ({
  id: "r1",
  direction: "incoming",
  relationType: "proposed_to",
  status: "pending",
  amount: "5000",
  currency: "EUR",
  notes: null,
  otherEntity: { id: "v1", entityType: "venture", slug: "atlas", title: "Atlas", stage: "proposal" },
  ...over,
});
const show = (relations: IVEntityRelationDetail[], canEdit = true) =>
  render(
    <FundProposalsPanel
      fund={
        { id: "f1", slug: "seed", title: "Seed", metadata: { currency: "EUR" }, relations, canEdit } as IVEntityDetail
      }
      ventures={[{ id: "v1", slug: "atlas", title: "Atlas", stage: "proposal" } as IVEntitySummary]}
      viewer={{ isParticipant: true, isIVAdmin: false }}
      onRefresh={onRefresh}
    />,
  );
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const amount = () => screen.getByLabelText("Allocation amount for Atlas");

beforeEach(() => {
  vi.resetAllMocks();
  $decide.mockResolvedValue(reply({ ok: true }));
  $propose.mockResolvedValue(reply({ id: "r2" }, 201));
});

it("approves the amount asked for, or the one the host typed", async () => {
  show([proposal()]);
  expect(amount()).toHaveValue("5000");
  click("Approve");
  await waitFor(() => expect(onRefresh).toHaveBeenCalledOnce());
  const approval = { relationType: "funded_by", status: "approved" };
  expect($decide).toHaveBeenLastCalledWith({
    param: { slug: "seed", relationId: "r1" },
    json: { ...approval, amount: "5000" },
  });

  fireEvent.change(amount(), { target: { value: "4,000" } });
  click("Approve");
  expect(await screen.findByRole("alert")).toHaveTextContent("valid non-negative number");
  expect($decide).toHaveBeenCalledOnce();

  fireEvent.change(amount(), { target: { value: "4000" } });
  click("Approve");
  await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(2));
  expect($decide.mock.lastCall?.[0].json).toEqual({ ...approval, amount: "4000" });
});

it("rejects a proposal, and says when it can't", async () => {
  $decide.mockResolvedValue(reply("Internal Server Error", 500));
  show([proposal()]);
  click("Reject");
  expect(await screen.findByRole("alert")).toHaveTextContent("Failed to reject proposal");
  expect($decide.mock.lastCall?.[0].json).toEqual({ status: "rejected" });
  expect(onRefresh).not.toHaveBeenCalled();
});

it("shows decisions already made, and leaves deciding to the fund's editors", () => {
  show([proposal(), proposal({ id: "r2", relationType: "funded_by", status: "approved", amount: "3000" })], false);
  expect(screen.getByText("1 pending · 1 funded")).toBeInTheDocument();
  expect(screen.getByText("€3,000")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
});

it("submits a proposal from one of your ventures", async () => {
  show([]);
  fireEvent.change(screen.getByLabelText("Requested Amount (EUR)"), { target: { value: "750" } });
  click("Submit Proposal");
  expect(await screen.findByText("Proposal submitted to this Fund.")).toBeInTheDocument();
  expect($propose).toHaveBeenCalledWith({
    param: { slug: "atlas" },
    json: { targetEntityId: "f1", relationType: "proposed_to", amount: "750", notes: null },
  });
  expect(screen.getByLabelText("Requested Amount (EUR)")).toHaveValue("");
});
