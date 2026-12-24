import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("d3-force", () => import("./fakes/d3-force"));
vi.mock("@xyflow/react", () => import("./fakes/xyflow"));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/myweb",
}));
vi.mock("@/lib/api", () => {
  const relations = {
    candidates: { $get: vi.fn() },
    subgraph: { $get: vi.fn() },
    value: { ":relateeId": { $put: vi.fn(), $delete: vi.fn() } },
  };
  return { apiClient: { api: { relations, me: { "last-updated-web": { $put: vi.fn() } } } } };
});

import { MyWeb } from "@/app/myweb/my-web";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply, testQueryClient } from "./helpers";

const { relations, me } = apiClient.api;
const $feed = vi.mocked(relations.candidates.$get);
const $web = vi.mocked(relations.subgraph.$get);
const $relate = vi.mocked(relations.value[":relateeId"].$put);
const $done = vi.mocked(me["last-updated-web"].$put);

const node = (id: string, displayName: string) => ({ id, slug: id, displayName, avatarUrl: null });
const ME = node("me", "Me");
const BAO = node("bao", "Bao");
const card = (member: typeof BAO) => ({ ...member, location: null, reason: { type: "member" } });
const feedOf = (...members: (typeof BAO)[]) => reply({ suggestions: [], otherMembers: members.map(card) });

const client = testQueryClient();
beforeEach(async () => {
  vi.resetAllMocks();
  client.clear();
  localStorage.clear();
  $feed.mockResolvedValue(feedOf(BAO, node("cal", "Cal")));
  $web.mockResolvedValue(reply({ centerId: "me", nodes: [ME], edges: [] }));
  $relate.mockResolvedValue(reply({ ok: true }));
  $done.mockResolvedValue(reply({ ok: true }));
  renderWithQuery(<MyWeb initialLastUpdatedWeb={new Date(0)} />, client);
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
  await screen.findByRole("button", { name: /Bao/ });
});

it("moves a member from the suggestions into the web once related", async () => {
  fireEvent.click(screen.getByRole("button", { name: /Bao/ }));
  $feed.mockResolvedValue(feedOf(node("cal", "Cal")));
  $web.mockResolvedValue(
    reply({ centerId: "me", nodes: [ME, BAO], edges: [{ relatorId: "me", relateeId: "bao", value: 2 }] }),
  );
  fireEvent.click(await screen.findByRole("button", { name: /Acquaintance/ }));

  expect(await screen.findByTestId("node-bao", {}, { timeout: 3000 })).toBeInTheDocument();
  expect($relate.mock.lastCall?.[0].param).toEqual({ relateeId: "bao" });
  expect(screen.queryByRole("button", { name: /Bao/ })).toBeNull();
  expect(screen.getByRole("button", { name: /Cal/ })).toBeInTheDocument();
});

it("records the visit and puts the suggestions away on Done", async () => {
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(screen.queryByText("Add people to your relational web")).toBeNull());
  expect($done).toHaveBeenCalledOnce();
});

it("keeps the suggestions on screen when refreshing them fails", async () => {
  $feed.mockResolvedValue(reply({}, 500));
  await act(async () => {
    await client.invalidateQueries();
    // The cache tells its components in a later task.
    await new Promise((resolve) => setTimeout(resolve));
  });
  expect(screen.getByRole("button", { name: /Bao/ })).toBeInTheDocument();
});
