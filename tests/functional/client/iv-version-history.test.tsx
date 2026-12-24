import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => {
  const versions = { $get: vi.fn(), ":versionId": { restore: { $post: vi.fn() } } };
  return { apiClient: { api: { iv: { entities: { ":slug": { versions } } } } } };
});

import { SpaceVersionsDialog } from "@/components/iv/space-versions-dialog";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply } from "./helpers";

const versionsApi = apiClient.api.iv.entities[":slug"].versions;

it("says Restoring… on the version being restored only", async () => {
  const version = { bodyMarkdown: "", widgets: [], createdAt: "2026-01-01T00:00:00Z", editedBy: null };
  vi.mocked(versionsApi.$get).mockResolvedValue(
    reply({ versions: ["v3", "v2", "v1"].map((id) => ({ ...version, id })) }),
  );
  vi.mocked(versionsApi[":versionId"].restore.$post).mockReturnValue(new Promise<never>(() => {}));
  renderWithQuery(<SpaceVersionsDialog slug="seed" canEdit onRestored={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Version History" }));

  // The newest is the page as it is, so it has no button.
  const [older] = await screen.findAllByRole("button", { name: "Restore" });
  fireEvent.click(older);
  expect(await screen.findByRole("button", { name: "Restoring…" })).toBe(older);
  expect(screen.getAllByRole("button", { name: "Restore" })).toHaveLength(1);
});
