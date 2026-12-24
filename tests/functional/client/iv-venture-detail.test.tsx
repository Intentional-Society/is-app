import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/lib/api", () => {
  const members = { $post: vi.fn(), ":profileId": { $delete: vi.fn() } };
  const bySlug = { $get: vi.fn(), $patch: vi.fn(), members, relations: { $post: vi.fn() } };
  return { apiClient: { api: { iv: { entities: { ":slug": bySlug } } } } };
});
// These have their own data, or need a real browser.
vi.mock("@/components/markdown-editor", () => import("./fakes/markdown-editor"));
vi.mock("@/components/member-typeahead", () => ({
  MemberTypeahead: ({ onSelect }: { onSelect: (m: object) => void }) => (
    <button type="button" onClick={() => onSelect({ id: "cy", displayName: "CY" })}>
      pick Cy
    </button>
  ),
}));
vi.mock("@/components/iv/comments-thread", () => ({ CommentsThread: () => null }));
vi.mock("@/components/iv/space-versions-dialog", () => ({ SpaceVersionsDialog: () => null }));

import { VentureDetailClient } from "@/components/iv/ventures/venture-detail-client";
import { apiClient } from "@/lib/api";
import type { IVEntityDetail } from "@/lib/iv/types";
import type { IVWidgetInstance } from "@/lib/iv/widgets";

import { reply } from "./helpers";

const entityApi = apiClient.api.iv.entities[":slug"];
const $get = vi.mocked(entityApi.$get);
const $patch = vi.mocked(entityApi.$patch);
const $setRole = vi.mocked(entityApi.members.$post);
const $remove = vi.mocked(entityApi.members[":profileId"].$delete);
const $propose = vi.mocked(entityApi.relations.$post);

const member = (id: string, role: IVEntityDetail["members"][number]["role"]) => ({
  id,
  displayName: id.toUpperCase(),
  slug: id,
  role,
  joinedAt: "2026-01-01T00:00:00Z",
});
const widget = (id: string, title: string): IVWidgetInstance => ({
  id,
  type: "markdown_callout",
  title,
  config: { body: `${title} body`, tone: "neutral" },
});
const venture = (over: Partial<IVEntityDetail> = {}): IVEntityDetail => ({
  id: "v1",
  entityType: "venture",
  slug: "atlas",
  title: "Atlas",
  subtitleOrThesis: null,
  bodyMarkdown: "",
  coverImageUrl: null,
  themeColor: null,
  stage: "active",
  affiliation: "internal_iv",
  access: { audience: "program", entityIds: [] },
  metadata: { fundingGoal: 1000, externalLinks: [{ label: "Site", url: "https://atlas.example" }] },
  approvedFunding: 250,
  disbursedFunding: 0,
  widgets: [widget("w1", "First"), widget("w2", "Second")],
  memberCount: 2,
  members: [member("ada", "owner"), member("bea", "member")],
  relations: [],
  decisions: [],
  events: [],
  canEdit: true,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  ...over,
});
const FUND = { id: "f1", title: "Seed", stage: "active" as const, currency: "USD" };
const show = (over?: Partial<IVEntityDetail>) =>
  render(<VentureDetailClient initialEntity={venture(over)} availableFunds={[FUND]} />);
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.resetAllMocks();
  $get.mockResolvedValue(reply({ entity: venture() }));
  $patch.mockResolvedValue(reply({ entity: venture({ title: "Atlas II" }) }));
});

it("shows progress to the funding goal, and offers no editing to a viewer who can't", () => {
  show({ canEdit: false });
  expect(screen.getByText("of $1,000 goal (25%)")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Site" })).toHaveAttribute("href", "https://atlas.example");
  expect(screen.queryAllByRole("button")).toEqual([]);
});

describe("editing", () => {
  it("saves the fields, the links and the widgets in their new order", async () => {
    show();
    click(/Edit Venture/);
    type("Name", " Atlas II ");
    type("Funding Goal (USD)", "");
    click("Move First down");
    fireEvent.change(screen.getAllByLabelText(/Heading for/)[1], { target: { value: "Renamed" } });
    click("Save Changes");

    expect(await screen.findByRole("heading", { level: 1, name: "Atlas II" })).toBeInTheDocument();
    const { json } = $patch.mock.calls[0][0] as { json: Partial<IVEntityDetail> };
    expect(json).toMatchObject({
      title: "Atlas II",
      metadata: { fundingGoal: null, externalLinks: [{ label: "Site", url: "https://atlas.example" }] },
    });
    expect(json.widgets?.map((w) => w.title)).toEqual(["Second", "Renamed"]);
  });

  it("refuses a link that isn't a web address, before sending anything", async () => {
    show();
    click(/Edit Venture/);
    fireEvent.change(screen.getByLabelText("External link URL"), { target: { value: "javascript:alert(1)" } });
    click("Save Changes");
    expect(await screen.findByRole("alert")).toHaveTextContent("http(s)");
    expect($patch).not.toHaveBeenCalled();
  });

  it("starts from the saved venture each time it opens", () => {
    show();
    click(/Edit Venture/);
    type("Name", "Scratch");
    click("Cancel");
    click(/Edit Venture/);
    expect(screen.getByLabelText("Name")).toHaveValue("Atlas");
  });
});

describe("the team", () => {
  it("adds the picked member in the chosen role", async () => {
    $setRole.mockResolvedValue(reply({ ok: true }));
    show();
    click(/Team/);
    click("pick Cy");
    click("Add Member");
    await waitFor(() => expect($get).toHaveBeenCalledOnce());
    expect($setRole).toHaveBeenCalledWith({ param: { slug: "atlas" }, json: { profileId: "cy", role: "co_host" } });
  });

  it("explains why the only owner has to stay", async () => {
    $setRole.mockResolvedValue(reply({ error: "last_owner" }, 409));
    $remove.mockResolvedValue(reply({ error: "last_owner" }, 409));
    show();
    click(/Team/);
    fireEvent.change(screen.getByLabelText("Role for ADA"), { target: { value: "member" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("at least one owner");
    const ada = screen.getByLabelText("Role for ADA").closest("li") as HTMLElement;
    fireEvent.click(within(ada).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect($remove).toHaveBeenCalledWith({ param: { slug: "atlas", profileId: "ada" } }));
    expect(await screen.findByRole("alert")).toHaveTextContent("at least one owner");
  });
});

it("proposes the venture to a fund", async () => {
  $propose.mockResolvedValue(reply({ id: "r1" }, 201));
  show();
  click(/Propose to Fund/);
  type("Requested Amount (USD, optional)", "lots");
  click("Submit Proposal");
  expect(await screen.findByRole("alert")).toHaveTextContent("valid positive number");
  type("Requested Amount (USD, optional)", "1500");
  click("Submit Proposal");
  await waitFor(() =>
    expect($propose).toHaveBeenCalledExactlyOnceWith({
      param: { slug: "atlas" },
      json: { targetEntityId: "f1", relationType: "proposed_to", amount: "1500", notes: null },
    }),
  );
});

it("asks for the amount in the chosen fund's currency", () => {
  const euro = { ...FUND, id: "f2", title: "Euro", currency: "EUR" };
  render(<VentureDetailClient initialEntity={venture()} availableFunds={[FUND, euro]} />);
  click(/Propose to Fund/);
  expect(screen.getByLabelText("Requested Amount (USD, optional)")).toBeInTheDocument();
  type("Target Fund", "f2");
  expect(screen.getByLabelText("Requested Amount (EUR, optional)")).toBeInTheDocument();
});
