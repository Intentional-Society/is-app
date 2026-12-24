import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, type MockInstance, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/api", () => {
  const commons = { $post: vi.fn(), ":slug": { $patch: vi.fn() } };
  return { apiClient: { api: { iv: { commons } } } };
});
vi.mock("@/components/markdown-editor", () => import("./fakes/markdown-editor"));

import { UploadArtifactDialog } from "@/components/iv/commons/upload-artifact-dialog";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply, testQueryClient } from "./helpers";

const $create = vi.mocked(apiClient.api.iv.commons.$post);
const $update = vi.mocked(apiClient.api.iv.commons[":slug"].$patch);
const upload = vi.fn();
let refreshList: MockInstance;
const DOC = { slug: "deck", title: "Deck" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", upload);
  $create.mockResolvedValue(reply({ document: DOC }, 201));
  $update.mockResolvedValue(reply({ document: DOC }));
  const client = testQueryClient();
  refreshList = vi.spyOn(client, "invalidateQueries");
  renderWithQuery(<UploadArtifactDialog entities={[]} />, client);
  fireEvent.click(screen.getByRole("button", { name: /Upload Artifact/ }));
});
afterEach(() => vi.unstubAllGlobals());

const type = (value: string) => fireEvent.change(screen.getByLabelText("Title"), { target: { value } });
const attach = () =>
  fireEvent.change(screen.getByLabelText(/Attachment/), { target: { files: [new File(["x"], "deck.pdf")] } });
const closed = () => waitFor(() => expect(screen.queryByLabelText("Title")).toBeNull());
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save Artifact" }));

it("creates the document, then attaches the file", async () => {
  upload.mockResolvedValue(reply({ document: { ...DOC, storagePath: "p" } }));
  type("Deck");
  attach();
  save();
  await closed();
  expect($create).toHaveBeenCalledOnce();
  expect(upload.mock.calls[0][0]).toBe("/api/iv/commons/deck/file");
  // The list shows what the upload changed, so it loads again after that.
  await waitFor(() => expect(refreshList).toHaveBeenCalledWith({ queryKey: ["iv", "commons"] }));
  expect(refreshList.mock.invocationCallOrder[0]).toBeGreaterThan(upload.mock.invocationCallOrder[0]);
});

it("retries a failed upload on the same document, with any edits", async () => {
  upload.mockResolvedValueOnce(reply({ error: "Storage is down" }, 500)).mockResolvedValue(reply({ document: DOC }));
  type("Deck");
  attach();
  save();
  expect(await screen.findByText("Storage is down")).toBeInTheDocument();

  // Closing the dialog in between loses nothing.
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await closed();
  fireEvent.click(screen.getByRole("button", { name: /Upload Artifact/ }));
  expect(screen.getByLabelText("Title")).toHaveValue("Deck");

  type("Deck v2");
  save();
  await closed();
  expect($create).toHaveBeenCalledOnce();
  expect($update).toHaveBeenCalledWith({
    param: { slug: "deck" },
    json: expect.objectContaining({ title: "Deck v2" }),
  });
});
