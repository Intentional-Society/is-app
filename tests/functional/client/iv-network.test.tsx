import { act, fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("d3-force", () => import("./fakes/d3-force"));
vi.mock("@xyflow/react", () => import("./fakes/xyflow"));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ apiClient: { api: { iv: { portal: { network: { $get: vi.fn() } } } } } }));

import { IVNetworkClient } from "@/app/iv/network/iv-network-client";
import { apiClient } from "@/lib/api";
import type { IVNetworkGraph } from "@/lib/iv/types";

import { renderWithQuery, reply } from "./helpers";

const $get = vi.mocked(apiClient.api.iv.portal.network.$get);
const member = (id: string) => ({ id, slug: id, displayName: id.toUpperCase(), avatarUrl: null });
const graph = (...ids: string[]) =>
  ({
    viewerId: "ada",
    rootId: ids[0],
    nodes: ids.map(member),
    edges: [],
    entities: [
      {
        id: "f1",
        entityType: "fund",
        slug: "seed",
        title: "Seed Fund",
        stage: "active",
        memberCount: 1,
        memberIds: ["bea"],
      },
    ],
  }) satisfies IVNetworkGraph;

it("loads a chosen space's own web, and never shows everyone's under its name", async () => {
  // The first answer refreshes everyone's web; the second is the fund's.
  let answer = (_: never) => {};
  $get.mockResolvedValueOnce(reply(graph("ada", "bea", "cal")));
  $get.mockReturnValueOnce(new Promise<never>((resolve) => (answer = resolve)));
  renderWithQuery(<IVNetworkClient initialData={graph("ada", "bea", "cal")} />);
  expect(screen.getByText(/3 members/)).toBeInTheDocument();

  fireEvent.change(screen.getByRole("combobox"), { target: { value: "f1" } });
  expect(screen.getByText("Loading network map…")).toBeInTheDocument();
  expect(screen.queryByText(/3 members/)).toBeNull();
  expect(screen.queryByTestId("node-cal")).toBeNull();

  await act(async () => answer(reply(graph("bea"))));
  expect(await screen.findByTestId("node-bea")).toBeInTheDocument();
  expect(screen.getByText(/1 member /)).toBeInTheDocument();
});
