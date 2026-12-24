import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/api", () => {
  const commons = { $post: vi.fn(), ":slug": { $patch: vi.fn() } };
  return { apiClient: { api: { iv: { commons } } } };
});
vi.mock("@/components/markdown-editor", () => ({ MarkdownEditor: () => null }));

import { UploadArtifactDialog } from "@/components/iv/commons/upload-artifact-dialog";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply } from "./helpers";

const $create = vi.mocked(apiClient.api.iv.commons.$post);
const $update = vi.mocked(apiClient.api.iv.commons[":slug"].$patch);
const upload = vi.fn();
const onCreated = vi.fn();
const DOC = { slug: "deck", title: "Deck" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", upload);
  $create.mockResolvedValue(reply({ document: DOC }, 201));
  $update.mockResolvedValue(reply({ document: DOC }));
  renderWithQuery(<UploadArtifactDialog entities={[]} onCreated={onCreated} />);
  fireEvent.click(screen.getByRole("button", { name: /Upload Artifact/ }));
});
afterEach(() => vi.unstubAllGlobals());

const type = (value: string) => fireEvent.change(screen.getByLabelText("Title"), { target: { value } });
const attach = () =>
  fireEvent.change(screen.getByLabelText(/Attachment/), { target: { files: [new File(["x"], "deck.pdf")] } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save Artifact" }));

it("creates the document, then attaches the file", async () => {
  upload.mockResolvedValue(reply({ document: { ...DOC, storagePath: "p" } }));
  type("Deck");
  attach();
  save();
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ ...DOC, storagePath: "p" }));
  expect($create).toHaveBeenCalledOnce();
  expect(upload.mock.calls[0][0]).toBe("/api/iv/commons/deck/file");
});

it("retries a failed upload on the same document, with any edits", async () => {
  upload.mockResolvedValueOnce(reply({ error: "Storage is down" }, 500)).mockResolvedValue(reply({ document: DOC }));
  type("Deck");
  attach();
  save();
  expect(await screen.findByText("Storage is down")).toBeInTheDocument();

  type("Deck v2");
  save();
  await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect($create).toHaveBeenCalledOnce();
  expect($update).toHaveBeenCalledWith({
    param: { slug: "deck" },
    json: expect.objectContaining({ title: "Deck v2" }),
  });
});
