import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api", () => {
  const participants = { $post: vi.fn(), ":profileId": { $delete: vi.fn() } };
  const byId = { $get: vi.fn(), $patch: vi.fn(), $delete: vi.fn(), participants };
  return { apiClient: { api: { admin: { programs: { ":id": byId } } } } };
});
// These have their own tests, or need a real browser.
vi.mock("@/components/markdown-editor", () => import("./fakes/markdown-editor"));
vi.mock("@/app/admin/programs/[id]/program-features-panel", () => ({ ProgramFeaturesPanel: () => null }));
vi.mock("@/app/admin/programs/[id]/program-emails-panel", () => ({ ProgramEmailsPanel: () => null }));
vi.mock("@/components/member-typeahead", () => ({
  MemberTypeahead: ({ onSelect }: { onSelect: (m: { id: string }) => void }) => (
    <button type="button" onClick={() => onSelect({ id: "bea" })}>
      pick Bea
    </button>
  ),
}));

import { ProgramDetail } from "@/app/admin/programs/[id]/program-detail";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply } from "./helpers";

const program = apiClient.api.admin.programs[":id"];
const $get = vi.mocked(program.$get);
const $patch = vi.mocked(program.$patch);
const $delete = vi.mocked(program.$delete);
const $add = vi.mocked(program.participants.$post);
const $remove = vi.mocked(program.participants[":profileId"].$delete);

const ADA = { id: "ada", slug: "ada", displayName: "Ada", avatarUrl: null, assignedAt: "2026-01-01T00:00:00Z" };
const PROGRAM = {
  id: "p1",
  name: "Pods",
  slug: "pods",
  blurb: null,
  description: "Old words",
  buttondownTag: null,
  signupsOpen: true,
  archivedAt: null,
  participants: [ADA],
};
const show = async (over: Partial<typeof PROGRAM> = {}) => {
  $get.mockResolvedValue(reply({ program: { ...PROGRAM, ...over } }));
  renderWithQuery(<ProgramDetail programId="p1" />);
  await screen.findByLabelText("Name");
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const save = () => screen.getByRole("button", { name: "Save changes" });

beforeEach(() => vi.resetAllMocks());

it("says when the program doesn't exist", async () => {
  $get.mockResolvedValue(reply({ error: "not_found" }, 404));
  renderWithQuery(<ProgramDetail programId="p1" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Program not found.");
});

describe("details", () => {
  it("saves only real changes, trimmed, with blanks cleared", async () => {
    $patch.mockResolvedValue(reply({ ok: true }));
    await show();
    expect(save()).toBeDisabled();
    type("Name", "  Pods ");
    expect(save()).toBeDisabled();

    type("Name", " Presence Pods ");
    fireEvent.click(save());
    await waitFor(() => expect($get).toHaveBeenCalledTimes(2));
    expect($patch).toHaveBeenCalledWith({
      param: { id: "p1" },
      json: { name: "Presence Pods", slug: "pods", blurb: null, description: "Old words", buttondownTag: null },
    });
  });

  it("can't be saved without a name or a slug", async () => {
    await show();
    type("Name", " ");
    expect(save()).toBeDisabled();
    type("Name", "Pods 2");
    type("Slug", "");
    expect(save()).toBeDisabled();
  });

  it("explains a slug another program has", async () => {
    $patch.mockResolvedValue(reply({ error: "slug_conflict" }, 409));
    await show();
    type("Slug", "taken");
    fireEvent.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("A program with a similar name already exists.");
  });

  it("closes signups and archives, one field at a time", async () => {
    $patch.mockResolvedValue(reply({ ok: true }));
    await show();
    click("Close signups");
    await waitFor(() => expect($patch).toHaveBeenCalledWith({ param: { id: "p1" }, json: { signupsOpen: false } }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Archive" })).toBeEnabled());
    click("Archive");
    await waitFor(() => expect($patch).toHaveBeenLastCalledWith({ param: { id: "p1" }, json: { archived: true } }));
  });
});

it("keeps unsaved edits when a refresh fails", async () => {
  $add.mockResolvedValue(reply({ ok: true }));
  await show();
  type("Name", "Half typed");
  $get.mockResolvedValue(reply("Internal Server Error", 500));
  click("pick Bea");
  await waitFor(() => expect($get).toHaveBeenCalledTimes(2));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't refresh");
  expect(screen.getByLabelText("Name")).toHaveValue("Half typed");
});

describe("participants", () => {
  it("adds the picked member", async () => {
    $add.mockResolvedValue(reply({ error: "already_member" }, 409));
    await show();
    click("pick Bea");
    expect(await screen.findByRole("alert")).toHaveTextContent("That member is already a participant.");
    expect($add).toHaveBeenCalledWith({ param: { id: "p1" }, json: { profileId: "bea" } });
  });

  it("removes a participant and refreshes", async () => {
    $remove.mockResolvedValue(reply({ ok: true }));
    await show();
    click("Remove");
    await waitFor(() => expect($get).toHaveBeenCalledTimes(2));
    expect($remove).toHaveBeenCalledWith({ param: { id: "p1", profileId: "ada" } });
  });
});

describe("deleting the program", () => {
  it("isn't offered while anyone takes part", async () => {
    await show();
    expect(screen.getByRole("button", { name: "Delete program" })).toHaveAttribute("aria-disabled", "true");
  });

  it("asks first, then returns to the list", async () => {
    $delete.mockResolvedValue(reply({ ok: true }));
    await show({ participants: [] });
    click("Delete program");
    expect($delete).not.toHaveBeenCalled();
    click("Yes, delete program");
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/admin/programs"));
  });

  it("stays, with the reason, when someone joined meanwhile", async () => {
    $delete.mockResolvedValue(reply({ error: "has_participants" }, 409));
    await show({ participants: [] });
    click("Delete program");
    click("Yes, delete program");
    expect(await screen.findByRole("alert")).toHaveTextContent("Remove every participant");
    expect(router.push).not.toHaveBeenCalled();
  });
});
