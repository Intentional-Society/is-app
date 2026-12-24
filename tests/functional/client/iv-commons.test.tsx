import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ apiClient: { api: { iv: { commons: { $get: vi.fn() } } } } }));
vi.mock("@/components/markdown-editor", () => import("./fakes/markdown-editor"));

import { CommonsClient } from "@/components/iv/commons/commons-client";
import { apiClient } from "@/lib/api";
import type { IVDocumentSummary, IVEntitySummary } from "@/lib/iv/types";

import { renderWithQuery, reply, testQueryClient } from "./helpers";

const $get = vi.mocked(apiClient.api.iv.commons.$get);
const viewer = { tier: "iv_participant" as const, isParticipant: false, isIVAdmin: false };
const doc = (slug: string) =>
  ({
    id: slug,
    slug,
    title: slug.toUpperCase(),
    docType: "article",
    markdownContent: "",
    access: { audience: "program", entityIds: [] },
    taggedEntityIds: ["f1", "hidden"],
    updatedAt: "2026-02-01T12:00:00Z",
  }) as unknown as IVDocumentSummary;
const fund = { id: "f1", entityType: "fund", slug: "seed", title: "Seed Fund" } as IVEntitySummary;

const client = testQueryClient();
beforeEach(() => {
  vi.resetAllMocks();
  client.clear();
  $get.mockResolvedValue(reply({ viewer, documents: [doc("charter")] }));
  renderWithQuery(
    <CommonsClient
      initialDocuments={[doc("charter")]}
      viewer={viewer}
      entities={[fund]}
      initialQuery=""
      initialDocType=""
      initialEntityId=""
    />,
    client,
  );
});

it("links a document to the spaces the viewer can see", () => {
  expect(screen.getByRole("link", { name: "CHARTER" })).toHaveAttribute("href", "/iv/commons/charter");
  expect(screen.getByRole("link", { name: "Seed Fund" })).toHaveAttribute("href", "/iv/funds/seed");
});

it("searches on submit, and clears back to everything", async () => {
  $get.mockResolvedValue(reply({ viewer, documents: [] }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: " tea " } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(await screen.findByText("No matching Learning Commons artifacts found.")).toBeInTheDocument();
  expect($get).toHaveBeenLastCalledWith({ query: { q: "tea" } });

  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  await waitFor(() => expect(screen.getByRole("searchbox")).toHaveValue(""));
  expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
});

it("keeps the list on screen when refreshing it fails", async () => {
  $get.mockResolvedValue(reply({}, 500));
  await act(async () => {
    await client.invalidateQueries();
    // The cache tells its components in a later task.
    await new Promise((resolve) => setTimeout(resolve));
  });
  expect($get).toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "CHARTER" })).toBeInTheDocument();
});
