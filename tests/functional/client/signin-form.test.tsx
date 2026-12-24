import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const auth = vi.hoisted(() => ({ signInWithPassword: vi.fn(), signInWithOtp: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth }) }));

import { SigninForm } from "@/app/signin/signin-form";

const typeEmail = (email: string) => fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

const submitPassword = () => {
  typeEmail("member@example.test");
  click("Sign in with password instead");
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "hunter2" } });
  click("Sign in");
};

describe("SigninForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    render(<SigninForm />);
  });

  it("signs in with the password and goes home", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    submitPassword();
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/"));
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: "member@example.test", password: "hunter2" });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("shows a wrong password, and doesn't fall back to an email link", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { message: "Invalid login credentials" } });
    submitPassword();
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid login credentials");
    expect(router.push).not.toHaveBeenCalled();
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("emails a link by default, only to an existing account", async () => {
    auth.signInWithOtp.mockResolvedValue({ error: null });
    typeEmail("member@example.test");
    click("Send sign-in link");
    expect(await screen.findByText("member@example.test")).toBeInTheDocument();
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: "member@example.test",
      options: { emailRedirectTo: `${window.location.origin}/auth/callback?type=email`, shouldCreateUser: false },
    });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  // GoTrue answers 422 otp_disabled for an unknown email when shouldCreateUser
  // is false. Showing it doesn't aid enumeration, and hiding it hurts typos.
  it("explains an email with no account", async () => {
    auth.signInWithOtp.mockResolvedValue({ error: { code: "otp_disabled", message: "Signups not allowed for otp" } });
    typeEmail("stranger@example.test");
    click("Send sign-in link");
    expect(await screen.findByRole("alert")).toHaveTextContent("No account found for that email");
  });

  it("says when a resend fails, and leaves the button to try again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    auth.signInWithOtp.mockResolvedValue({ error: null });
    typeEmail("member@example.test");
    click("Send sign-in link");
    await screen.findByText("member@example.test");
    for (let s = 0; s < 60; s++) await act(() => vi.advanceTimersByTimeAsync(1000));

    auth.signInWithOtp.mockResolvedValueOnce({ error: { message: "email rate limit exceeded" } });
    click("Resend email");
    expect(await screen.findByRole("alert")).toHaveTextContent("email rate limit exceeded");
    expect(screen.queryByText("Link resent.")).toBeNull();
    click("Resend email");
    expect(await screen.findByText("Link resent.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    vi.useRealTimers();
  });
});
