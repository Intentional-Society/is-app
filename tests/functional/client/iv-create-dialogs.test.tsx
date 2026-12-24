import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/api", () => ({
  apiClient: { api: { iv: { meetings: { events: { $post: vi.fn() }, decisions: { $post: vi.fn() } } } } },
}));
vi.mock("@/components/member-typeahead", () => ({ MemberTypeahead: () => null }));

import { CreateDecisionDialog } from "@/components/iv/meetings/create-decision-dialog";
import { CreateEventDialog } from "@/components/iv/meetings/create-event-dialog";
import { apiClient } from "@/lib/api";
import type { IVEntitySummary } from "@/lib/iv/types";

import { reply } from "./helpers";

const $event = vi.mocked(apiClient.api.iv.meetings.events.$post);
const $decision = vi.mocked(apiClient.api.iv.meetings.decisions.$post);
const FUND = { id: "f1", title: "Seed Fund", entityType: "fund" } as IVEntitySummary;
const onCreated = vi.fn();
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => vi.resetAllMocks());

it("schedules a meeting, in the organizer's own time", async () => {
  $event.mockResolvedValue(reply({ event: { id: "m1" } }, 201));
  render(<CreateEventDialog entities={[FUND]} onCreated={onCreated} />);
  click("Schedule Meeting");
  type("Title", " Review ");
  type("Starts at", "2026-03-04T10:00");
  type("Ends at", "2026-03-04T09:00");
  fireEvent.click(screen.getByLabelText(/Seed Fund/));
  click("Create Meeting");
  expect(await screen.findByRole("alert")).toHaveTextContent("must end after it starts");
  expect($event).not.toHaveBeenCalled();

  type("Ends at", "2026-03-04T11:00");
  click("Create Meeting");
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: "m1" }));
  // The tests run on Pacific time.
  expect($event.mock.calls[0][0].json).toMatchObject({
    title: "Review",
    startsAt: "2026-03-04T18:00:00.000Z",
    endsAt: "2026-03-04T19:00:00.000Z",
    timeZone: "America/Los_Angeles",
    taggedEntityIds: ["f1"],
  });

  click("Schedule Meeting");
  expect(screen.getByLabelText("Title")).toHaveValue("");
});

it("explains that a decision for the tagged spaces needs one tagged", async () => {
  $decision.mockResolvedValue(reply({ decision: { id: "d1" } }, 201));
  render(<CreateDecisionDialog entities={[FUND]} events={[]} onCreated={onCreated} />);
  click("Log Decision");
  type("Decision Summary", "Fund it");
  type("Visibility", "entities");
  click("Save Decision");
  expect(await screen.findByRole("alert")).toHaveTextContent("Tag at least one space");
  expect($decision).not.toHaveBeenCalled();

  fireEvent.click(screen.getByLabelText(/Seed Fund/));
  click("Save Decision");
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: "d1" }));
  expect($decision.mock.calls[0][0].json).toMatchObject({ access: { audience: "entities" }, taggedEntityIds: ["f1"] });
});
