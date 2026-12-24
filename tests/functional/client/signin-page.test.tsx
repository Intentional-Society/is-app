import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server-user", () => ({ getServerUser: async () => null }));
vi.mock("@/app/signin/signin-form", () => ({ SigninForm: () => null }));

import SigninPage from "@/app/signin/page";

it("explains a failed link by its likely causes, and doesn't blame the browser", async () => {
  render(await SigninPage({ searchParams: Promise.resolve({ error: "verify_failed" }) }));
  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent(/expired or been used/);
  expect(alert).not.toHaveTextContent(/browser/);
});
