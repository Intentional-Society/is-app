import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/iv/funds/seed" }));

import { CirclePackingMap } from "@/components/iv/circle-packing-map";
import { IVShell } from "@/components/iv/iv-shell";

it("marks the section you are in, on its pages too", () => {
  render(
    <IVShell tier="iv_participant" programSlug={null}>
      page
    </IVShell>,
  );
  expect(screen.getByRole("link", { current: "page" })).toHaveTextContent("Funds");
});

it("marks the filter that is on", () => {
  render(<CirclePackingMap entities={[]} />);
  expect(screen.getByRole("button", { pressed: true })).toHaveTextContent("all");
  fireEvent.click(screen.getByRole("button", { name: "idea" }));
  expect(screen.getByRole("button", { pressed: true })).toHaveTextContent("idea");
});
