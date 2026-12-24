import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("d3-force", () => import("./fakes/d3-force"));
vi.mock("@xyflow/react", () => import("./fakes/xyflow"));

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

vi.mock("@/lib/api", () => ({
  apiClient: { api: { relations: { "mini-map": { ":profileId": { $get: vi.fn() } } } } },
}));

import { ProfileMiniMap } from "@/app/members/[id]/profile-mini-map";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply } from "./helpers";

const $get = vi.mocked(apiClient.api.relations["mini-map"][":profileId"].$get);

const node = (id: string, displayName: string) => ({ id, slug: id, displayName, avatarUrl: null });

const withPath = {
  emphasizedId: "them",
  viewerId: "me",
  nodes: [node("them", "Them"), node("x", "X"), node("y", "Y"), node("me", "Me")],
  edges: [
    { relatorId: "them", relateeId: "x", value: 4 },
    { relatorId: "x", relateeId: "me", value: 3 },
    { relatorId: "them", relateeId: "y", value: 2 },
  ],
  pathToViewer: ["them", "x", "me"],
};

const justThem = {
  emphasizedId: "them",
  viewerId: "me",
  nodes: [node("them", "Them")],
  edges: [],
  pathToViewer: [],
};

const renderMiniMap = () => renderWithQuery(<ProfileMiniMap profileId="them" memberName="Them" />);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ProfileMiniMap", () => {
  it("shows a loading message while the map is pending", () => {
    $get.mockReturnValue(new Promise(() => {}) as never); // never resolves
    renderMiniMap();
    expect(screen.getByText("Loading map…")).toBeVisible();
  });

  it("shows an error alert when the request fails", async () => {
    $get.mockResolvedValue({ ok: false, status: 500 } as never);
    renderMiniMap();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the map.");
  });

  it("lights your path to them, and nothing else", async () => {
    $get.mockResolvedValue(reply(withPath));
    renderMiniMap();
    await screen.findByTestId("node-them");
    const lit = [...document.querySelectorAll<HTMLElement>('[data-testid^="edge-"]')]
      .filter((edge) => edge.dataset.stroke === "var(--color-success)")
      .map((edge) => edge.dataset.testid);
    expect(lit).toEqual(["edge-them->x", "edge-x->me"]);
  });

  it("opens a member's profile when they are clicked", async () => {
    $get.mockResolvedValue(reply(withPath));
    renderMiniMap();
    fireEvent.click(await screen.findByTestId("node-x"));
    expect(router.push).toHaveBeenCalledWith("/members/x");
  });

  it("draws just the member when no path leads to you", async () => {
    $get.mockResolvedValue(reply(justThem));
    renderMiniMap();
    expect(await screen.findByTestId("node-them")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
