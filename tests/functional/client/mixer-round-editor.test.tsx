import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  apiClient: {
    api: {
      admin: {
        mixer: {
          programs: { ":id": { fairness: { $get: vi.fn() } } },
          rounds: {
            ":id": {
              $delete: vi.fn(),
              participants: { $put: vi.fn() },
              suggest: { $post: vi.fn() },
              check: { $post: vi.fn() },
              groups: { $put: vi.fn() },
              commit: { $post: vi.fn() },
            },
          },
        },
      },
    },
  },
}));

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { RoundEditor } from "@/app/admin/mixer/rounds/[id]/round-editor";
import { apiClient } from "@/lib/api";
import type { MixerRoundDetail } from "@/lib/api-types";

const mixer = apiClient.api.admin.mixer;
const round = mixer.rounds[":id"];
const ok = (body: unknown) => ({ ok: true, json: async () => body }) as never;
const fail = (error: string) => ({ ok: false, json: async () => ({ error }) }) as never;

const person = (n: number) => ({ id: `person-${n}`, profileId: `profile-${n}`, name: `Person ${n}` });
const member = (n: number, timesMet = 0) => ({
  profileId: `profile-${n}`,
  personId: `person-${n}`,
  name: `Person ${n}`,
  timesMet,
  lastRound: null,
  flag: timesMet === 0 ? "never" : null,
});

const roundData = (overrides: Partial<MixerRoundDetail> = {}): MixerRoundDetail => ({
  round: {
    id: "round-1",
    programId: "program-1",
    programName: "Gumball Machine",
    period: "Q4",
    year: 2026,
    committedAt: null,
    defaultGroupSize: 2,
    name: "Gumball Machine · Q4 2026",
  },
  participants: [1, 2, 3, 4].map(person),
  groups: [],
  pairings: [],
  ...overrides,
});

const renderEditor = (data: MixerRoundDetail) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RoundEditor data={data} />
    </QueryClientProvider>,
  );

// The names on the chips of each group, in order.
const groupNames = () =>
  screen
    .getAllByRole("listitem")
    .filter((li) => /^Group \d/.test(li.textContent ?? ""))
    .map((li) =>
      within(li)
        .getAllByRole("button", { pressed: false })
        .map((button) => button.textContent)
        .filter((text) => text?.startsWith("Person")),
    );

describe("RoundEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(mixer.programs[":id"].fairness.$get).mockResolvedValue(
      ok({ roster: [1, 2, 3, 4, 5].map((n) => member(n, n)) }),
    );
    vi.mocked(round.check.$post).mockImplementation((async ({ json }: { json: { groups: string[][] } }) =>
      ok({ checks: json.groups.map(() => ({ repeats: [] })) })) as never);
  });

  describe("participants", () => {
    it("starts a new round with the whole roster selected", async () => {
      renderEditor(roundData({ participants: [] }));
      expect(await screen.findByText("5 of 5 selected")).toBeInTheDocument();
      expect(screen.getByRole("checkbox", { name: /Person 5/ })).toBeChecked();
    });

    it("shows the saved participants as the selection", async () => {
      renderEditor(roundData());
      expect(await screen.findByText("4 of 5 selected")).toBeInTheDocument();
      expect(screen.getByRole("checkbox", { name: /Person 5/ })).not.toBeChecked();
    });

    it("saves the ticked members and the pasted names, and shows the names it couldn't place", async () => {
      vi.mocked(round.participants.$put).mockResolvedValue(
        ok({ participants: [], unmatched: ["Nobody"], ambiguous: ["Sam"] }),
      );
      renderEditor(roundData());
      fireEvent.click(await screen.findByRole("checkbox", { name: /Person 1/ }));
      fireEvent.change(screen.getByLabelText(/Paste a list of names/), { target: { value: "Nobody\nSam\nPerson 5" } });
      fireEvent.click(screen.getByRole("button", { name: "Save participants" }));

      expect(await screen.findByText("No member is called: Nobody")).toBeInTheDocument();
      expect(screen.getByText("More than one member is called: Sam")).toBeInTheDocument();
      expect(round.participants.$put).toHaveBeenCalledWith({
        param: { id: "round-1" },
        json: { profileIds: ["profile-2", "profile-3", "profile-4"], names: ["Nobody", "Sam", "Person 5"] },
      });
      // Only the names still to fix stay in the box.
      expect(screen.getByLabelText(/Paste a list of names/)).toHaveValue("Nobody\nSam");
    });
  });

  describe("groups", () => {
    const withGroups = () =>
      roundData({
        groups: [
          { id: "g1", position: 0, notes: null, memberIds: ["person-1", "person-2"] },
          { id: "g2", position: 1, notes: null, memberIds: ["person-3"] },
        ],
      });

    it("shows a suggestion with each group's check", async () => {
      vi.mocked(round.suggest.$post).mockResolvedValue(
        ok({
          groups: [
            ["person-1", "person-3"],
            ["person-2", "person-4"],
          ],
          checks: [],
        }),
      );
      vi.mocked(round.check.$post).mockResolvedValue(
        ok({
          checks: [
            { repeats: [] },
            { repeats: [{ a: "person-2", b: "person-4", rounds: ["Presence Pod · Q1 2026"] }] },
          ],
        }),
      );
      renderEditor(roundData());
      fireEvent.click(screen.getByRole("button", { name: "Suggest" }));

      expect(await screen.findByText("All new")).toBeInTheDocument();
      expect(screen.getByText("1 repeat")).toBeInTheDocument();
      expect(screen.getByText("Person 2 and Person 4 met before in Presence Pod · Q1 2026")).toBeInTheDocument();
      expect(groupNames()).toEqual([
        ["Person 1", "Person 3"],
        ["Person 2", "Person 4"],
      ]);
      expect(round.groups.$put).not.toHaveBeenCalled();
    });

    it("swaps two people when one is selected and then the other", async () => {
      renderEditor(withGroups());
      fireEvent.click(screen.getByRole("button", { name: "Person 1" }));
      expect(screen.getByRole("button", { name: "Person 1" })).toHaveAttribute("aria-pressed", "true");
      fireEvent.click(screen.getByRole("button", { name: "Person 3" }));
      expect(groupNames()).toEqual([["Person 3", "Person 2"], ["Person 1"]]);
    });

    it("moves the selected person into a group, or out of every group", async () => {
      renderEditor(withGroups());
      expect(screen.getByText("Not in a group (1)")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Person 4" }));
      // One Move here per group; the second is group 2's.
      fireEvent.click(screen.getAllByRole("button", { name: "Move here" })[1]);
      expect(groupNames()).toEqual([
        ["Person 1", "Person 2"],
        ["Person 3", "Person 4"],
      ]);

      fireEvent.click(screen.getByRole("button", { name: "Person 2" }));
      const moves = screen.getAllByRole("button", { name: "Move here" });
      fireEvent.click(moves[moves.length - 1]); // the "Not in a group" row
      expect(screen.getByText("Not in a group (1)")).toBeInTheDocument();
      expect(groupNames()[0]).toEqual(["Person 1"]);
    });

    it("won't commit while a group has one person", async () => {
      renderEditor(withGroups());
      expect(screen.getByRole("button", { name: "Commit round" })).toHaveAttribute("aria-disabled", "true");
    });

    it("saves the groups, then commits, on confirmation", async () => {
      vi.mocked(round.groups.$put).mockResolvedValue(ok({ ok: true }));
      vi.mocked(round.commit.$post).mockResolvedValue(ok({ ok: true }));
      renderEditor(
        roundData({ groups: [{ id: "g1", position: 0, notes: null, memberIds: ["person-1", "person-2"] }] }),
      );
      fireEvent.click(screen.getByRole("button", { name: "Commit round" }));
      expect(round.commit.$post).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Yes, commit" }));

      await waitFor(() => expect(round.commit.$post).toHaveBeenCalledWith({ param: { id: "round-1" } }));
      expect(round.groups.$put).toHaveBeenCalledWith({
        param: { id: "round-1" },
        json: { groups: [["person-1", "person-2"]] },
      });
    });

    it("explains a commit the server refuses", async () => {
      vi.mocked(round.groups.$put).mockResolvedValue(ok({ ok: true }));
      vi.mocked(round.commit.$post).mockResolvedValue(fail("not_draft"));
      renderEditor(
        roundData({ groups: [{ id: "g1", position: 0, notes: null, memberIds: ["person-1", "person-2"] }] }),
      );
      fireEvent.click(screen.getByRole("button", { name: "Commit round" }));
      fireEvent.click(screen.getByRole("button", { name: "Yes, commit" }));
      expect(await screen.findByText("This round is already committed.")).toBeInTheDocument();
    });
  });

  it("deletes the draft and returns to the mixer home", async () => {
    vi.mocked(round.$delete).mockResolvedValue(ok({ ok: true }));
    renderEditor(roundData());
    fireEvent.click(screen.getByRole("button", { name: "Delete draft" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete draft" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/mixer"));
  });
});
