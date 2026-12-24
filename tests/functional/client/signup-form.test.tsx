import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { check, signup, signInWithOtp } = vi.hoisted(() => ({
  check: vi.fn(),
  signup: vi.fn(),
  signInWithOtp: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  apiClient: { api: { invites: { ":code": { check: { $get: check }, signup: { $post: signup } } } } },
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { signInWithOtp } }) }));

import { SignupForm } from "@/app/signup/signup-form";

describe("SignupForm — prefilled invite code (#419)", () => {
  it("hides the code field when a complete code is prefilled from the link", () => {
    render(<SignupForm initialCode="ABCDE12345" intro="welcome" />);
    expect(screen.queryByLabelText("Invite code")).toBeNull();
    expect(screen.getByRole("button", { name: "Sign up!" })).toBeVisible();
  });

  it("shows the code field when no code is supplied", () => {
    render(<SignupForm initialCode="" intro="welcome" />);
    expect(screen.getByLabelText("Invite code")).toBeVisible();
  });

  it("shows the code field when a prefilled code is incomplete", () => {
    render(<SignupForm initialCode="ABC" intro="welcome" />);
    expect(screen.getByLabelText("Invite code")).toBeVisible();
  });
});

describe("SignupForm — creating the account", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    check.mockResolvedValue(Response.json({ valid: true, note: "come on in" }));
    signup.mockResolvedValue(Response.json({ ok: true }));
    signInWithOtp.mockResolvedValue({ error: null });
  });

  const submit = async () => {
    render(<SignupForm initialCode="ABCDE12345" intro="welcome" />);
    fireEvent.click(screen.getByRole("button", { name: "Sign up!" }));
    fireEvent.change(await screen.findByLabelText("Display name"), { target: { value: "Future Member" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "future@testfake.local" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify your email" }));
  };

  it("creates the account through the invite, then asks for a link that can't create one", async () => {
    await submit();

    expect(await screen.findByText(/for a sign-in link/)).toBeVisible();
    expect(signup).toHaveBeenCalledWith({
      param: { code: "ABCDE12345" },
      json: { email: "future@testfake.local", displayName: "Future Member" },
    });
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: "future@testfake.local",
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback?type=email&invite=ABCDE12345`,
        shouldCreateUser: false,
      },
    });
    expect(signup.mock.invocationCallOrder[0]).toBeLessThan(signInWithOtp.mock.invocationCallOrder[0]);
  });

  it.each([
    [
      "the invite was used meanwhile",
      () => Response.json({ error: "invalid_invite", reason: "redeemed" }, { status: 409 }),
      "That invite has already been used.",
    ],
    [
      "the email is malformed",
      () => Response.json({ error: "invalid_email" }, { status: 400 }),
      "That email address doesn't look right.",
    ],
    [
      "the server fails",
      () => new Response("Internal Server Error", { status: 500 }),
      "Something went wrong creating your account. Please try again.",
    ],
  ])("says so and sends no link when %s", async (_case, response, message) => {
    signup.mockResolvedValue(response());
    await submit();

    expect(await screen.findByText(message)).toBeVisible();
    expect(signInWithOtp).not.toHaveBeenCalled();
  });

  it("tries again from the same form after a failure", async () => {
    signup.mockResolvedValueOnce(Response.json({ error: "invalid_email" }, { status: 400 }));
    await submit();
    expect(await screen.findByText("That email address doesn't look right.")).toBeVisible();

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "fixed@testfake.local" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify your email" }));
    expect(await screen.findByText(/for a sign-in link/)).toHaveTextContent("fixed@testfake.local");
  });
});
