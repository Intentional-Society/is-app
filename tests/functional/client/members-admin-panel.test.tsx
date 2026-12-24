import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => {
  const byId = { $delete: vi.fn(), admin: { $patch: vi.fn() } };
  return { apiClient: { api: { admin: { members: { $get: vi.fn(), ":id": byId } } } } };
});

import { MembersAdminPanel } from "@/app/admin/members/members-admin-panel";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply } from "./helpers";

const members = apiClient.api.admin.members;
const $get = vi.mocked(members.$get);
const $delete = vi.mocked(members[":id"].$delete);
const $patch = vi.mocked(members[":id"].admin.$patch);

const member = (id: string, displayName: string | null, isAdmin = false) => ({
  id,
  displayName,
  isAdmin,
  avatarUrl: null,
  location: null,
});
const row = (name: string) => within(screen.getAllByText(name)[0].closest("li") as HTMLElement);

beforeEach(async () => {
  vi.resetAllMocks();
  $get.mockResolvedValue(
    reply({ members: [member("me", "Me", true), member("ada", "Ada"), member("bea", "Bea", true), member("x", null)] }),
  );
  renderWithQuery(<MembersAdminPanel currentUserId="me" />);
  await screen.findByText("Ada");
});

describe("admin access", () => {
  it("makes a member an admin, and refreshes the list", async () => {
    $patch.mockResolvedValue(reply({ ok: true }));
    fireEvent.click(row("Ada").getByRole("button", { name: "Make admin" }));
    await waitFor(() => expect($get).toHaveBeenCalledTimes(2));
    expect($patch).toHaveBeenCalledWith({ param: { id: "ada" }, json: { isAdmin: true } });
  });

  it("shows a refusal on that member's row only", async () => {
    $patch.mockResolvedValue(reply({ error: "self_demotion" }, 403));
    fireEvent.click(row("Bea").getByRole("button", { name: "Remove admin" }));
    expect(await row("Bea").findByRole("alert")).toHaveTextContent("You cannot remove your own admin status.");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("doesn't let you remove your own", () => {
    expect(row("Me").getByRole("button", { name: "Admin (you)" })).toBeDisabled();
  });

  it("offers no delete for an admin, who has to be demoted first", () => {
    expect(row("Bea").queryByRole("button", { name: "Delete account" })).toBeNull();
  });
});

describe("deleting a member", () => {
  // The first "Delete account" opens the confirmation, whose own comes last.
  const open = (name: string) => fireEvent.click(row(name).getByRole("button", { name: "Delete account" }));
  const confirm = (name: string) => row(name).getAllByRole("button", { name: "Delete account" }).at(-1) as HTMLElement;
  const type = (name: string, value: string) => fireEvent.change(row(name).getByRole("textbox"), { target: { value } });

  it("needs the member's name typed out", async () => {
    $delete.mockResolvedValue(reply({ ok: true }));
    open("Ada");
    expect(confirm("Ada")).toBeDisabled();
    type("Ada", "ada");
    expect(confirm("Ada")).toBeDisabled();
    type("Ada", "Ada");
    fireEvent.click(confirm("Ada"));
    await waitFor(() => expect($delete).toHaveBeenCalledExactlyOnceWith({ param: { id: "ada" } }));
  });

  it("asks for DELETE when the member has no name", () => {
    open("(unnamed)");
    type("(unnamed)", "DELETE");
    expect(confirm("(unnamed)")).toBeEnabled();
  });

  it("forgets the typed name on Cancel", () => {
    open("Ada");
    type("Ada", "Ada");
    fireEvent.click(row("Ada").getByRole("button", { name: "Cancel" }));
    open("Ada");
    expect(confirm("Ada")).toBeDisabled();
    expect($delete).not.toHaveBeenCalled();
  });

  it("keeps the confirmation open with the reason when it's refused", async () => {
    $delete.mockResolvedValue(reply({ error: "is_admin" }, 409));
    open("Ada");
    type("Ada", "Ada");
    fireEvent.click(confirm("Ada"));
    expect(await row("Ada").findByRole("alert")).toHaveTextContent("Remove this member's admin access");
    expect(row("Ada").getByRole("textbox")).toBeVisible();
  });
});
