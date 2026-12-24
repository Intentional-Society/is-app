import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

// A second provider gives its page a cache of its own. Invalidating from there
// leaves every other page showing the old data.
it("mounts the query cache once, in the root layout", () => {
  const app = path.resolve(__dirname, "../../../src/app");
  const mounts = readdirSync(app, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx") && readFileSync(path.join(app, file), "utf8").includes("<QueryProvider"))
    .map((file) => file.replaceAll("\\", "/"));
  expect(mounts).toEqual(["layout.tsx"]);
});
