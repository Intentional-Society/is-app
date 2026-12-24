import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/api", () => {
  const byId = { $patch: vi.fn(), "publish-to-commons": { $post: vi.fn() } };
  return { apiClient: { api: { iv: { meetings: { events: { ":id": byId } } } } } };
});
vi.mock("@/components/markdown-editor", () => ({
  MarkdownEditor: ({
    value,
    onChange,
    ariaLabel,
  }: {
    value: string;
    onChange: (v: string) => void;
    ariaLabel: string;
  }) => <textarea aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock("@/components/iv/comments-thread", () => ({ CommentsThread: () => null }));
vi.mock("@/components/iv/meetings/create-event-dialog", () => ({ CreateEventDialog: () => null }));
vi.mock("@/components/iv/meetings/create-decision-dialog", () => ({ CreateDecisionDialog: () => null }));

import { MeetingsClient } from "@/components/iv/meetings/meetings-client";
import { apiClient } from "@/lib/api";
import type { IVEventSummary } from "@/lib/iv/types";

import { reply } from "./helpers";

const eventApi = apiClient.api.iv.meetings.events[":id"];
const $save = vi.mocked(eventApi.$patch);
const $publish = vi.mocked(eventApi["publish-to-commons"].$post);

const event = (over: Partial<IVEventSummary> = {}): IVEventSummary => ({
  id: "m1",
  title: "Quarterly review",
  description: "Agenda: budgets",
  startsAt: "2026-03-01T17:00:00Z",
  endsAt: "2026-03-01T18:00:00Z",
  timeZone: "UTC",
  location: null,
  miroBoardUrl: null,
  sharedNotesUrl: null,
  minutesMarkdown: null,
  recordingUrl: null,
  taggedEntityIds: [],
  visibility: "program",
  createdBy: { id: "host", displayName: "Hana", slug: "hana" },
  ...over,
});
const show = (events: IVEventSummary[], currentUserId = "host") =>
  render(
    <MeetingsClient
      initialEvents={events}
      initialDecisions={[]}
      entities={[]}
      viewer={{ tier: "iv_participant", isParticipant: true, isIVAdmin: false }}
      currentUserId={currentUserId}
      renderedAtIso="2026-02-15T00:00:00Z"
    />,
  );
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const minutes = () => screen.getByLabelText("Minutes for Quarterly review");

beforeEach(() => {
  vi.resetAllMocks();
  $save.mockResolvedValue(reply({ event: event({ minutesMarkdown: "We met." }) }));
  $publish.mockResolvedValue(reply({ document: { slug: "review-minutes" } }));
});

it("splits meetings into upcoming and past", () => {
  show([event(), event({ id: "m2", title: "Kickoff", startsAt: "2026-01-01T17:00:00Z" })]);
  expect(screen.getByRole("heading", { name: "Upcoming Meetings (1)" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Past Meetings (1)" })).toBeInTheDocument();
});

it("lets the host write minutes, and others only read them", async () => {
  const { unmount } = show([event()]);
  click("Details & Minutes");
  fireEvent.change(minutes(), { target: { value: "We met." } });
  click("Save Minutes");
  expect(await screen.findByText("Minutes saved.")).toBeInTheDocument();
  expect($save).toHaveBeenCalledWith({
    param: { id: "m1" },
    json: { minutesMarkdown: "We met.", recordingUrl: null },
  });
  unmount();

  show([event()], "someone-else");
  click("Details & Minutes");
  expect(screen.getByText("No minutes recorded yet.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Save Minutes" })).toBeNull();
});

it("publishes the minutes on screen, or leaves the text to the server when there are none", async () => {
  show([event()]);
  click("Details & Minutes");
  click("Publish to Learning Commons");
  await waitFor(() => expect($publish).toHaveBeenCalledOnce());
  // The server falls back to the saved minutes, then the description.
  expect($publish.mock.calls[0][0].json).toEqual({ docType: "meeting_summary" });

  expect(await screen.findByRole("link", { name: "View in Learning Commons" })).toHaveAttribute(
    "href",
    "/iv/commons/review-minutes",
  );
  fireEvent.change(minutes(), { target: { value: "Draft minutes" } });
  click("Publish to Learning Commons");
  await waitFor(() => expect($publish).toHaveBeenCalledTimes(2));
  expect($publish.mock.calls[1][0].json).toEqual({ docType: "meeting_summary", markdownContent: "Draft minutes" });
});

it("announces that minutes were saved, or why they weren't", async () => {
  show([event({ minutesMarkdown: "We met." })]);
  click("Details & Minutes");
  click("Save Minutes");
  expect(await screen.findByRole("status")).toHaveTextContent("Minutes saved.");

  $save.mockResolvedValue(reply("Internal Server Error", 500));
  click("Save Minutes");
  expect(await screen.findByRole("alert")).toHaveTextContent("Failed to save meeting minutes.");
});
