import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  apiClient: {
    api: {
      programs: {
        $get: vi.fn(),
        ":id": { join: { $post: vi.fn() }, leave: { $post: vi.fn() } },
      },
    },
  },
}));

import { ProgramsList } from "@/app/programs/programs-list";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply } from "./helpers";

const $list = vi.mocked(apiClient.api.programs.$get);
const $leave = vi.mocked(apiClient.api.programs[":id"].leave.$post);
const $join = vi.mocked(apiClient.api.programs[":id"].join.$post);

const program = (joined: boolean, id = "p1", name = "Book Club") => ({
  id,
  slug: id,
  name,
  blurb: null,
  description: null,
  signupsOpen: true,
  memberCount: joined ? 3 : 2,
  memberAvatars: [],
  joined,
  joinedAt: joined ? "2026-01-01T00:00:00.000Z" : null,
});
const listOf = (...programs: ReturnType<typeof program>[]) => reply({ programs });
const listResponse = (joined: boolean) => listOf(program(joined));

describe("ProgramsList leave confirmation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    $list.mockResolvedValue(listResponse(true));
    $leave.mockResolvedValue(reply());
  });

  it("does not leave on the first click, and Cancel backs out", async () => {
    renderWithQuery(<ProgramsList />);
    fireEvent.click(await screen.findByRole("button", { name: "Leave program" }));
    expect(screen.getByRole("button", { name: "Yes, leave program" })).toBeInTheDocument();
    expect($leave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Leave program" })).toBeInTheDocument();
    expect($leave).not.toHaveBeenCalled();
  });

  it("leaves on confirm and holds the card locked until the refetch lands", async () => {
    renderWithQuery(<ProgramsList />);
    fireEvent.click(await screen.findByRole("button", { name: "Leave program" }));

    // Hold the post-leave refetch open to observe the window between the POST
    // returning and fresh data arriving.
    let finishRefetch: (value: never) => void = () => {};
    $list.mockReturnValueOnce(new Promise<never>((resolve) => (finishRefetch = resolve)));
    fireEvent.click(screen.getByRole("button", { name: "Yes, leave program" }));

    await waitFor(() => expect($leave).toHaveBeenCalledWith({ param: { id: "p1" } }));
    expect(await screen.findByRole("button", { name: "Leaving…" })).toHaveAttribute("aria-disabled", "true");
    // The stale `joined` card must not offer a live Leave button mid-refetch.
    expect(screen.queryByRole("button", { name: "Leave program" })).not.toBeInTheDocument();

    await act(async () => finishRefetch(listResponse(false)));
    expect(await screen.findByRole("button", { name: "Join program" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Leaving…" })).not.toBeInTheDocument();
  });

  it("shows the error and returns to the Leave button when leaving fails", async () => {
    $leave.mockResolvedValue(reply({}, 500));
    renderWithQuery(<ProgramsList />);
    fireEvent.click(await screen.findByRole("button", { name: "Leave program" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, leave program" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Failed to leave program.");
    expect(await screen.findByRole("button", { name: "Leave program" })).toBeEnabled();
  });
  it("ignores a slower, older refetch that lands after a newer one", async () => {
    $list.mockResolvedValue(listOf(program(true, "p1", "Book Club"), program(false, "p2", "Garden Club")));
    $join.mockResolvedValue(reply());
    renderWithQuery(<ProgramsList />);
    const card = (name: string) => within(screen.getByRole("heading", { name }).closest("li") as HTMLElement);
    await screen.findByRole("heading", { name: "Book Club" });

    // Leave Book Club, then join Garden Club before the first refetch returns.
    let finishOlder: (value: never) => void = () => {};
    let finishNewer: (value: never) => void = () => {};
    $list.mockReturnValueOnce(new Promise<never>((resolve) => (finishOlder = resolve)));
    $list.mockReturnValueOnce(new Promise<never>((resolve) => (finishNewer = resolve)));
    fireEvent.click(card("Book Club").getByRole("button", { name: "Leave program" }));
    fireEvent.click(card("Book Club").getByRole("button", { name: "Yes, leave program" }));
    await waitFor(() => expect($leave).toHaveBeenCalled());
    fireEvent.click(card("Garden Club").getByRole("button", { name: "Join program" }));
    await waitFor(() => expect($join).toHaveBeenCalled());

    // The newer refetch (both changes applied) lands first; the older one, a
    // snapshot from before Garden Club was joined, lands last.
    await act(async () => finishNewer(listOf(program(false, "p1", "Book Club"), program(true, "p2", "Garden Club"))));
    await act(async () => finishOlder(listOf(program(false, "p1", "Book Club"), program(false, "p2", "Garden Club"))));

    expect(card("Garden Club").getByRole("button", { name: "Leave program" })).toBeInTheDocument();
    expect(card("Garden Club").queryByRole("button", { name: "Join program" })).not.toBeInTheDocument();
  });
  it("keeps a card locked until the newest refetch lands, even when its own was superseded", async () => {
    $list.mockResolvedValue(listOf(program(true, "p1", "Book Club"), program(false, "p2", "Garden Club")));
    $join.mockResolvedValue(reply());
    renderWithQuery(<ProgramsList />);
    const card = (name: string) => within(screen.getByRole("heading", { name }).closest("li") as HTMLElement);
    await screen.findByRole("heading", { name: "Book Club" });

    let finishOlder: (value: never) => void = () => {};
    let finishNewer: (value: never) => void = () => {};
    $list.mockReturnValueOnce(new Promise<never>((resolve) => (finishOlder = resolve)));
    $list.mockReturnValueOnce(new Promise<never>((resolve) => (finishNewer = resolve)));
    fireEvent.click(card("Book Club").getByRole("button", { name: "Leave program" }));
    fireEvent.click(card("Book Club").getByRole("button", { name: "Yes, leave program" }));
    await waitFor(() => expect($leave).toHaveBeenCalled());
    fireEvent.click(card("Garden Club").getByRole("button", { name: "Join program" }));
    await waitFor(() => expect($join).toHaveBeenCalled());

    // Book Club's own refetch lands but is superseded, so the list still shows
    // the old snapshot. The card must not unlock over it.
    await act(async () => finishOlder(listOf(program(false, "p1", "Book Club"), program(false, "p2", "Garden Club"))));
    expect(card("Book Club").getByRole("button", { name: "Leaving…" })).toHaveAttribute("aria-disabled", "true");

    await act(async () => finishNewer(listOf(program(false, "p1", "Book Club"), program(true, "p2", "Garden Club"))));
    expect(await card("Book Club").findByRole("button", { name: "Join program" })).toBeEnabled();
  });

  it("does not unlock a card that is mid-request when another card acts", async () => {
    $list.mockResolvedValue(listOf(program(true, "p1", "Book Club"), program(false, "p2", "Garden Club")));
    let finishJoin: (value: never) => void = () => {};
    $join.mockReturnValueOnce(new Promise<never>((resolve) => (finishJoin = resolve)));
    renderWithQuery(<ProgramsList />);
    const card = (name: string) => within(screen.getByRole("heading", { name }).closest("li") as HTMLElement);
    await screen.findByRole("heading", { name: "Book Club" });

    fireEvent.click(card("Garden Club").getByRole("button", { name: "Join program" }));
    expect(await card("Garden Club").findByRole("button", { name: "Joining…" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    // Leave Book Club to completion while Garden Club's join is still in flight.
    fireEvent.click(card("Book Club").getByRole("button", { name: "Leave program" }));
    fireEvent.click(card("Book Club").getByRole("button", { name: "Yes, leave program" }));
    await waitFor(() => expect($leave).toHaveBeenCalled());
    await waitFor(() => expect($list.mock.calls.length).toBeGreaterThan(1));
    expect(card("Garden Club").getByRole("button", { name: "Joining…" })).toHaveAttribute("aria-disabled", "true");

    await act(async () => finishJoin(reply()));
  });
  it("keeps keyboard focus on the Join button while the join runs", async () => {
    $list.mockResolvedValue(listResponse(false));
    $join.mockReturnValue(new Promise(() => {}) as never);
    renderWithQuery(<ProgramsList />);
    const join = await screen.findByRole("button", { name: "Join program" });
    join.focus();
    fireEvent.click(join);
    const joining = await screen.findByRole("button", { name: "Joining…" });
    expect(joining).toHaveAttribute("aria-disabled", "true");
    expect(joining).toHaveFocus();
  });
  it("keeps Leave locked on a card whose own join is still running when another card's refetch shows it joined", async () => {
    $list.mockResolvedValue(listOf(program(false, "p1", "Book Club"), program(true, "p2", "Garden Club")));
    let finishJoin: (value: never) => void = () => {};
    $join.mockReturnValueOnce(new Promise<never>((resolve) => (finishJoin = resolve)));
    renderWithQuery(<ProgramsList />);
    const card = (name: string) => within(screen.getByRole("heading", { name }).closest("li") as HTMLElement);
    await screen.findByRole("heading", { name: "Book Club" });

    fireEvent.click(card("Book Club").getByRole("button", { name: "Join program" }));
    await waitFor(() => expect($join).toHaveBeenCalled());

    // Leaving Garden Club triggers a refetch that already shows Book Club as joined.
    $list.mockResolvedValueOnce(listOf(program(true, "p1", "Book Club"), program(false, "p2", "Garden Club")));
    fireEvent.click(card("Garden Club").getByRole("button", { name: "Leave program" }));
    fireEvent.click(card("Garden Club").getByRole("button", { name: "Yes, leave program" }));
    expect(await card("Garden Club").findByRole("button", { name: "Join program" })).toBeInTheDocument();

    const leave = card("Book Club").getByRole("button", { name: "Leave program" });
    expect(leave).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(leave);
    expect(card("Book Club").queryByRole("button", { name: "Yes, leave program" })).not.toBeInTheDocument();

    await act(async () => finishJoin(reply()));
  });
  it("refetches after a request that throws, and only then unlocks the card", async () => {
    $list.mockResolvedValue(listResponse(false));
    $join.mockRejectedValue(new Error("network down"));
    renderWithQuery(<ProgramsList />);
    fireEvent.click(await screen.findByRole("button", { name: "Join program" }));

    // The POST threw, but the server may have applied it; the list must reload.
    expect(await screen.findByRole("alert")).toHaveTextContent("network down");
    await waitFor(() => expect($list).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: "Join program" })).toBeEnabled();
  });

  it("refetches after a leave request that throws", async () => {
    $leave.mockRejectedValue(new Error("network down"));
    renderWithQuery(<ProgramsList />);
    fireEvent.click(await screen.findByRole("button", { name: "Leave program" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, leave program" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("network down");
    await waitFor(() => expect($list).toHaveBeenCalledTimes(2));
  });
  it("keeps the programs on screen when the refetch after a failed request also fails, and offers a retry", async () => {
    $leave.mockRejectedValue(new Error("network down"));
    renderWithQuery(<ProgramsList />);
    fireEvent.click(await screen.findByRole("button", { name: "Leave program" }));
    $list.mockRejectedValueOnce(new Error("no connection"));
    fireEvent.click(screen.getByRole("button", { name: "Yes, leave program" }));

    // Both messages show: what the action hit, and that the refresh failed.
    expect(await screen.findByText("network down")).toBeInTheDocument();
    expect(await screen.findByText("no connection")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Book Club" })).toBeInTheDocument();

    // Retry reloads, and the load message clears once a fetch succeeds.
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByText("no connection")).not.toBeInTheDocument());
    expect(screen.getByRole("heading", { name: "Book Club" })).toBeInTheDocument();
  });

  it("keeps the programs and reports the load failure when the refetch after a successful request fails", async () => {
    renderWithQuery(<ProgramsList />);
    fireEvent.click(await screen.findByRole("button", { name: "Leave program" }));
    $list.mockResolvedValueOnce(reply({}, 503));
    fireEvent.click(screen.getByRole("button", { name: "Yes, leave program" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Failed to load programs.");
    expect(screen.getByRole("heading", { name: "Book Club" })).toBeInTheDocument();
  });

  it("still shows a load error when the first load fails", async () => {
    $list.mockResolvedValue(reply({}, 500));
    renderWithQuery(<ProgramsList />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Failed to load programs.");
    expect(screen.queryByRole("heading", { name: "Book Club" })).not.toBeInTheDocument();

    // Retry recovers without a page refresh.
    $list.mockResolvedValue(listResponse(true));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Book Club" })).toBeInTheDocument();
    expect(screen.queryByText("Failed to load programs.")).not.toBeInTheDocument();
  });
});
