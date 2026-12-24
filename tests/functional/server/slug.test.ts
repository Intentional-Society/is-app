import { expect, it } from "vitest";

import { nextSlug, toSlug } from "@/lib/slug";

it.each([
  ["Aria Chen", "aria-chen"],
  ["  O'Brien & Co. ", "o-brien-co"],
  ["José Álvarez", "jose-alvarez"],
  ["Zoë", "zoe"],
  ["李雷", ""],
])("turns %j into %j", (name, slug) => {
  expect(toSlug(name)).toBe(slug);
});

it("numbers a taken slug", () => {
  expect(nextSlug("aria-chen")).toBe("aria-chen-2");
  expect(nextSlug("aria-chen-2")).toBe("aria-chen-3");
});
