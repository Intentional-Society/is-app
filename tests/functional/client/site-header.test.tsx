import type { User } from "@supabase/supabase-js";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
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

const show = (props: Partial<ComponentProps<typeof SiteHeader>> = {}, initialUser: User | null = user) =>
  render(
    <AuthProvider initialUser={initialUser}>
      <SiteHeader displayName="Ada" isAdmin={false} isIvParticipant={false} {...props} />
    </AuthProvider>,
  );
const openMenu = async (props?: Parameters<typeof show>[0]) => {
  show(props);
  fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
  return screen.findByRole("dialog");
};

beforeEach(() => {
  mockPathname = "/";
});

it("shows a home link and the menu to a signed-in member, except during welcome", () => {
  mockPathname = "/members";
  const { unmount } = show();
  expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
  expect(screen.getByRole("button", { name: "Open menu" })).toBeVisible();
  unmount();

  mockPathname = "/welcome/profile";
  expect(show().container).toBeEmptyDOMElement();
  mockPathname = "/";
  expect(show({}, null).container).toBeEmptyDOMElement();
});

describe("the menu", () => {
  it("lists links, and says so to a screen reader", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const menu = within(await openMenu());
    expect(menu.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/me#settings",
      "/me#profile",
      "/",
      "/programs",
      "/members",
      "/intentions",
      "/wishes",
      "/myweb",
      "/invites",
      "/about",
      expect.stringMatching(/^https:\/\/docs\.google\.com\/forms/),
    ]);
    expect(menu.getByRole("link", { name: "Settings" })).toBeVisible();
    expect(errors).not.toHaveBeenCalled();
  });

  it("closes when a link is followed", async () => {
    const menu = within(await openMenu());
    fireEvent.click(menu.getByRole("link", { name: "Ada" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows Admin to admins, and IV only to its participants", async () => {
    const menu = within(await openMenu({ isAdmin: true }));
    expect(menu.getByRole("link", { name: "Admin dashboard" })).toHaveAttribute("href", "/admin");
    expect(menu.queryByRole("link", { name: "IV Dashboard" })).toBeNull();
  });

  it("shows IV to a participant", async () => {
    const menu = within(await openMenu({ isIvParticipant: true }));
    expect(menu.getByRole("link", { name: "IV Dashboard" })).toHaveAttribute("href", "/iv");
    expect(menu.queryByRole("link", { name: "Admin dashboard" })).toBeNull();
  });

  it("offers the theme the page isn't in, however it got there", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    // As when a member picks Dark in settings.
    show();
    applyThemePreference("dark");
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    fireEvent.click(await screen.findByRole("button", { name: "Switch to light mode" }));
    expect(document.documentElement).not.toHaveClass("dark");
    expect(await screen.findByRole("button", { name: "Switch to dark mode" })).toBeVisible();
    vi.unstubAllGlobals();
    localStorage.clear();
  });
});
