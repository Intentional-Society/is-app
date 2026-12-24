import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { expect, it } from "vitest";

import { CirclePackingMap } from "@/components/iv/circle-packing-map";
import type { IVEntitySummary } from "@/lib/iv/types";

const css = readFileSync("src/app/globals.css", "utf8");
// A token's value in a theme: the last one set in that theme's block.
const valueIn = (selector: string, token: string) =>
  css
    .split(`\n${selector} {`)
    .slice(1)
    .map((rest) => rest.split("\n}")[0].match(new RegExp(`${token}: ([^;]+);`))?.[1])
    .findLast(Boolean);

const space = (id: string, over: Partial<IVEntitySummary>) =>
  ({
    id,
    slug: id,
    title: id,
    stage: "active",
    memberCount: 1,
    metadata: {},
    financials: {},
    ...over,
  }) as IVEntitySummary;

it("outlines every kind of space in a color that follows the theme", () => {
  const { container } = render(
    <CirclePackingMap
      entities={[
        space("fund", { entityType: "fund" }),
        space("internal", { entityType: "venture", affiliation: "internal_iv" }),
        space("external", { entityType: "venture", affiliation: "external_peripheral" }),
      ]}
    />,
  );
  const outlines = new Set(
    [...container.querySelectorAll("circle[stroke]")].map((c) => c.getAttribute("stroke")?.match(/^var\((.+)\)$/)?.[1]),
  );
  expect(outlines.size).toBeGreaterThanOrEqual(3);
  // A color written out, which can't follow the theme.
  expect(outlines).not.toContain(undefined);
  for (const token of outlines) {
    expect(valueIn(":root", token ?? ""), token).toBeDefined();
    expect(valueIn(".dark", token ?? ""), token).not.toBe(valueIn(":root", token ?? ""));
  }
});
