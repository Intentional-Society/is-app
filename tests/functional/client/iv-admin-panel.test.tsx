import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => {
  const admin = { members: { $get: () => new Promise(() => {}) }, "inject-widget": { $post: vi.fn() } };
  return { apiClient: { api: { iv: { treasury: { admin } } } } };
});

import { IVAdminPanel } from "@/components/iv/treasury/iv-admin-panel";

import { renderWithQuery } from "./helpers";

it("shows the title a widget gets when none is typed, which depends on the space", () => {
  renderWithQuery(<IVAdminPanel initialMembers={[]} />);
  const title = screen.getByLabelText("Custom Widget Title (optional)");
  expect(title).toHaveAttribute("placeholder", "Fund Balance");

  fireEvent.change(screen.getByLabelText("Widget Type"), { target: { value: "members_roster" } });
  expect(title).toHaveAttribute("placeholder", "Fund Stewards & Members");
  fireEvent.change(screen.getByLabelText("Target Space Type"), { target: { value: "venture" } });
  expect(title).toHaveAttribute("placeholder", "Team & Contributors");
});
