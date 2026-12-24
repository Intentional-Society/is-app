import type { User } from "@supabase/supabase-js";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SiteHeader } from "@/components/site-header";
import { applyThemePreference } from "@/lib/theme";

// jsdom renders outside a Next router, where usePathname() is null;
// SiteHeader branches on it (all header chrome hidden during /welcome).
let mockPathname = "/";
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => mockPathname,
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      }),
    },
  }),
}));

import { AuthProvider } from "@/components/auth-provider";

const user = { id: "u1", email: "a@b.c" } as unknown as User;

describe("SiteHeader", () => {
  beforeEach(() => {
    mockPathname = "/";
  });

  it("shows the home icon and menu outside /welcome", () => {
    mockPathname = "/members";
    render(
      <AuthProvider initialUser={user}>
        <SiteHeader displayName={null} isAdmin={false} isIvParticipant={false} />
      </AuthProvider>,
    );
    const home = screen.getByRole("link", { name: "Home" });
    expect(home).toBeVisible();
    expect(home).toHaveAttribute("href", "/");
    expect(screen.getByRole("button", { name: /open menu/i })).toBeVisible();
  });

  it("renders nothing during the welcome flow", () => {
    mockPathname = "/welcome/profile";
    const { container } = render(
      <AuthProvider initialUser={user}>
        <SiteHeader displayName={null} isAdmin={false} isIvParticipant={false} />
      </AuthProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when there is no user", () => {
    const { container } = render(
      <AuthProvider initialUser={null}>
        <SiteHeader displayName={null} isAdmin={false} isIvParticipant={false} />
      </AuthProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders the menu trigger when a user is present", () => {
    render(
      <AuthProvider initialUser={user}>
        <SiteHeader displayName={null} isAdmin={false} isIvParticipant={false} />
      </AuthProvider>,
    );
    expect(screen.getByRole("button", { name: /open menu/i })).toBeVisible();
  });

  it("opening the menu logs no console errors", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <AuthProvider initialUser={user}>
        <SiteHeader displayName={null} isAdmin={false} isIvParticipant={false} />
      </AuthProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /open menu/i }));
    expect(await screen.findByText("Home")).toBeVisible();
    expect(errSpy).not.toHaveBeenCalled();
  });

  it("hides the Admin link when isAdmin is false", async () => {
    render(
      <AuthProvider initialUser={user}>
        <SiteHeader displayName={null} isAdmin={false} isIvParticipant={false} />
      </AuthProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /open menu/i }));
    await screen.findByText("Home");
    expect(screen.queryByText("Admin dashboard")).toBeNull();
  });

  it("shows the Admin link when isAdmin is true", async () => {
    render(
      <AuthProvider initialUser={user}>
        <SiteHeader displayName={null} isAdmin={true} isIvParticipant={false} />
      </AuthProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /open menu/i }));
    expect(await screen.findByText("Admin dashboard")).toBeVisible();
  });

  it("hides the IV Dashboard link from a non-participant, even an admin", async () => {
    render(
      <AuthProvider initialUser={user}>
        <SiteHeader displayName={null} isAdmin={true} isIvParticipant={false} />
      </AuthProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /open menu/i }));
    await screen.findByText("Home");
    expect(screen.queryByText("IV Dashboard")).toBeNull();
  });

  it("shows an IV Dashboard link to /iv for an IV participant", async () => {
    render(
      <AuthProvider initialUser={user}>
        <SiteHeader displayName={null} isAdmin={false} isIvParticipant={true} />
      </AuthProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /open menu/i }));
    const link = await screen.findByText("IV Dashboard");
    expect(link).toBeVisible();
    expect(link).toHaveAttribute("href", "/iv");
  });

  it("offers the theme the page isn't in, however it got there", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    render(
      <AuthProvider initialUser={user}>
        <SiteHeader displayName={null} isAdmin={false} isIvParticipant={false} />
      </AuthProvider>,
    );
    // As when a member picks Dark in settings.
    applyThemePreference("dark");
    fireEvent.click(screen.getByRole("button", { name: /open menu/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Switch to light mode" }));
    expect(document.documentElement).not.toHaveClass("dark");
    expect(await screen.findByRole("button", { name: "Switch to dark mode" })).toBeVisible();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("shows an About link to /about", async () => {
    render(
      <AuthProvider initialUser={user}>
        <SiteHeader displayName={null} isAdmin={false} isIvParticipant={false} />
      </AuthProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /open menu/i }));
    const link = await screen.findByText("About");
    expect(link).toBeVisible();
    expect(link.tagName).toBe("A");
    expect(link).toHaveAttribute("href", "/about");
  });

  it("shows Give Feedback link that opens in a new tab", async () => {
    render(
      <AuthProvider initialUser={user}>
        <SiteHeader displayName={null} isAdmin={false} isIvParticipant={false} />
      </AuthProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /open menu/i }));
    const link = await screen.findByText("Give Feedback");
    expect(link).toBeVisible();
    expect(link.tagName).toBe("A");
    expect(link).toHaveAttribute(
      "href",
      "https://docs.google.com/forms/d/e/1FAIpQLScXhdSxbQ3LxjiYhqN2fmuyy66SK292rTYEZV3QaHgzn1eVjA/viewform?usp=dialog",
    );
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });
});
