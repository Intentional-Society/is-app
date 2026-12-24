import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/lib/api", () => {
  const members = { $post: vi.fn(), ":profileId": { $delete: vi.fn() } };
  const bySlug = { $get: vi.fn(), $patch: vi.fn(), members };
  return { apiClient: { api: { iv: { entities: { ":slug": bySlug } } } } };
});
// These have their own data, or need a real browser.
vi.mock("@/components/markdown-editor", () => ({ MarkdownEditor: () => null }));
vi.mock("@/components/member-typeahead", () => ({ MemberTypeahead: () => null, MemberChip: () => null }));
vi.mock("@/components/iv/comments-thread", () => ({ CommentsThread: () => null }));
vi.mock("@/components/iv/funds/fund-proposals-panel", () => ({ FundProposalsPanel: () => null }));
vi.mock("@/components/iv/space-versions-dialog", () => ({ SpaceVersionsDialog: () => null }));

import { FundDetailClient } from "@/components/iv/funds/fund-detail-client";
import { apiClient } from "@/lib/api";
import type { IVEntityDetail } from "@/lib/iv/types";
import type { IVWidgetInstance } from "@/lib/iv/widgets";

import { reply } from "./helpers";

const entityApi = apiClient.api.iv.entities[":slug"];
const $patch = vi.mocked(entityApi.$patch);

const member = (id: string, role: IVEntityDetail["members"][number]["role"]) => ({
  id,
  displayName: id.toUpperCase(),
  slug: id,
  role,
  joinedAt: "2026-01-01T00:00:00Z",
});
const BOARD: IVWidgetInstance = {
  id: "board",
  type: "kanban_board",
  title: "Board",
  config: {
    columns: [
      { id: "todo", title: "To Do", items: [{ id: "c1", title: "Call bank" }] },
      { id: "done", title: "Done", items: [] },
    ],
  },
};
const fund = (over: Partial<IVEntityDetail> = {}): IVEntityDetail => ({
  id: "f1",
  entityType: "fund",
  slug: "seed",
  title: "Seed Fund",
  subtitleOrThesis: null,
  bodyMarkdown: "",
  coverImageUrl: null,
  themeColor: null,
  stage: "active",
  affiliation: "internal_iv",
  access: { audience: "program", entityIds: [] },
  metadata: { currency: "USD", totalCommitted: 5000 },
  widgets: [BOARD],
  memberCount: 1,
  members: [member("ada", "owner")],
  relations: [],
  decisions: [],
  events: [],
  canEdit: true,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  ...over,
});
const show = (over?: Partial<IVEntityDetail>) =>
  render(
    <FundDetailClient
      initialEntity={fund(over)}
      ventures={[]}
      viewer={{ tier: "iv_participant", isParticipant: true, isIVAdmin: false }}
    />,
  );
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const sent = () => {
  const call = $patch.mock.calls.at(-1);
  if (!call) throw new Error("nothing was saved");
  return call[0].json as Partial<IVEntityDetail>;
};

beforeEach(() => {
  vi.resetAllMocks();
  // Answers with the change applied, as the server does.
  $patch.mockImplementation((async ({ json }: { json: Partial<IVEntityDetail> }) =>
    reply({ entity: fund(json as Partial<IVEntityDetail>) })) as never);
});

describe("editing a fund", () => {
  it("saves the changed fields and closes the editor", async () => {
    show();
    click("Edit Fund & Layout");
    fireEvent.change(screen.getByLabelText("Fund Name"), { target: { value: " Seed Fund II " } });
    click("Save Changes");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Seed Fund II");
    expect(sent()).toMatchObject({ title: "Seed Fund II", metadata: { currency: "USD", totalCommitted: 5000 } });
    expect(screen.queryByLabelText("Fund Name")).toBeNull();
  });

  it("can clear the target amount", async () => {
    show();
    click("Edit Fund & Layout");
    fireEvent.change(screen.getByLabelText("Target / Committed Amount"), { target: { value: "" } });
    click("Save Changes");
    await waitFor(() => expect(sent()).toMatchObject({ metadata: { totalCommitted: null } }));
  });

  it("keeps unsaved layout changes when a card moves on the live board", async () => {
    show();
    click("Edit Fund & Layout");
    fireEvent.change(screen.getByLabelText("Heading for Update Kanban"), { target: { value: "Our board" } });
    click("Move Call bank to Done");
    await waitFor(() => expect($patch).toHaveBeenCalledOnce());
    // The board itself saved, with the title it has on the server.
    expect(sent().widgets).toEqual([expect.objectContaining({ title: "Board" })]);

    expect(await screen.findByRole("button", { name: "Move Call bank to To Do" })).toBeInTheDocument();
    expect(screen.getByLabelText("Heading for Update Kanban")).toHaveValue("Our board");
    // Saving the layout keeps the card where it was moved.
    click("Save Changes");
    await waitFor(() => expect($patch).toHaveBeenCalledTimes(2));
    const [widget] = sent().widgets as IVWidgetInstance<"kanban_board">[];
    expect(widget.title).toBe("Our board");
    expect(widget.config.columns.map((c) => c.items.length)).toEqual([0, 1]);
  });
});

it("shows a viewer who can't edit no controls that would fail", () => {
  show({ canEdit: false });
  expect(screen.getByText("Call bank")).toBeInTheDocument();
  expect(screen.queryAllByRole("button")).toEqual([]);
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("locks the only owner's role and removal", () => {
  show({ members: [member("ada", "owner"), member("bea", "member")] });
  expect(screen.getByLabelText("Role for ADA")).toBeDisabled();
  expect(screen.getByLabelText("Role for BEA")).toBeEnabled();
});
