import { AuthError } from "@supabase/supabase-js";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const auth = vi.hoisted(() => ({ updateUser: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth }) }));
vi.mock("@/lib/api", () => ({
  apiClient: { api: { me: { "password-flag": { $post: vi.fn() }, password: { $delete: vi.fn() } } } },
}));

import ResetPasswordPage from "@/app/auth/reset-password/page";
import { ChangePasswordForm } from "@/app/me/change-password-form";
import { RemovePasswordForm } from "@/app/me/remove-password-form";
import { apiClient } from "@/lib/api";

import { reply } from "./helpers";

const $flag = vi.mocked(apiClient.api.me["password-flag"].$post);
const $remove = vi.mocked(apiClient.api.me.password.$delete);

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.clearAllMocks();
  auth.updateUser.mockResolvedValue({ error: null });
  $flag.mockResolvedValue(reply());
});

// The recovery page and the settings form ask for a new password the same way.
describe.each([
  {
    name: "/auth/reset-password",
    ui: <ResetPasswordPage />,
    confirm: "Confirm password",
    submit: "Set password",
  },
  {
    name: "the settings form",
    ui: <ChangePasswordForm />,
    confirm: "Confirm new password",
    submit: "Set/update password",
  },
])("setting a password on $name", ({ ui, confirm, submit }) => {
  const fill = (password: string, repeat: string) => {
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: password } });
    fireEvent.change(screen.getByLabelText(confirm), { target: { value: repeat } });
    click(submit);
  };

  beforeEach(() => {
    render(ui);
  });

  it("rejects a short password, then a mismatched pair, without a request", async () => {
    fill("short", "short");
    expect(await screen.findByRole("alert")).toHaveTextContent("Password must be at least 8 characters.");
    fill("long-enough-1", "long-enough-2");
    expect(screen.getByRole("alert")).toHaveTextContent("Passwords do not match.");
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("saves a valid password and confirms", async () => {
    fill("long-enough-1", "long-enough-1");
    expect(await screen.findByText(/Password updated/)).toBeInTheDocument();
    expect(auth.updateUser).toHaveBeenCalledWith({ password: "long-enough-1" });
    // Settings offers to remove a password only once this has recorded it.
    expect($flag).toHaveBeenCalledOnce();
  });

  it("still confirms when only the recording fails, since the password is saved", async () => {
    $flag.mockRejectedValueOnce(new Error("offline"));
    fill("long-enough-1", "long-enough-1");
    await vi.waitFor(() => expect($flag).toHaveBeenCalledOnce());
    expect(await screen.findByText(/Password updated/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows Supabase's reason when it refuses", async () => {
    auth.updateUser.mockResolvedValue({ error: new AuthError("New password should be different") });
    fill("long-enough-1", "long-enough-1");
    expect(await screen.findByRole("alert")).toHaveTextContent("New password should be different");
    expect(screen.getByRole("button", { name: submit })).toBeEnabled();
  });
});

it("the settings form refreshes the page, which then offers to remove the password", async () => {
  render(<ChangePasswordForm />);
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: "long-enough-1" } });
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "long-enough-1" } });
  click("Set/update password");
  await vi.waitFor(() => expect(router.refresh).toHaveBeenCalled());
});

describe("RemovePasswordForm", () => {
  beforeEach(() => {
    render(<RemovePasswordForm />);
    click("Remove password");
  });

  it("asks first, and Cancel changes nothing", () => {
    click("Cancel");
    expect(screen.getByRole("button", { name: "Remove password" })).toBeInTheDocument();
    expect($remove).not.toHaveBeenCalled();
  });

  it("removes the password and refreshes the page", async () => {
    $remove.mockResolvedValue(reply());
    click("Yes, remove password");
    await vi.waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect($remove).toHaveBeenCalledOnce();
  });

  it("shows a failure, and can be tried again", async () => {
    $remove.mockResolvedValue(reply("Internal Server Error", 500));
    click("Yes, remove password");
    expect(await screen.findByRole("alert")).toHaveTextContent("Failed to remove password.");
    expect(router.refresh).not.toHaveBeenCalled();
    // Ready to try again.
    expect(screen.getByRole("button", { name: "Remove password" })).toBeEnabled();
  });
});
