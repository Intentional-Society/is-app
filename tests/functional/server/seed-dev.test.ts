import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

const LOCAL = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:1/postgres",
};

// `.invalid` never resolves, so nothing is reached if the guard is missing.
it.each([
  ["NEXT_PUBLIC_SUPABASE_URL", "https://project.invalid"],
  ["DATABASE_URL", "postgresql://user:hunter2@pooler.invalid:6543/postgres"],
  ["DATABASE_URL", "postgresql://user:hunter2@localhost.invalid:6543/postgres"],
])("scripts/seed-dev.ts refuses a remote %s: %s", (name, value) => {
  const { status, stderr } = spawnSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "scripts/seed-dev.ts"], {
    env: { ...process.env, ...LOCAL, [name]: value },
    encoding: "utf8",
  });
  expect(stderr).toContain(`Refusing to seed: ${name} points at`);
  expect(stderr).not.toContain("hunter2");
  expect(status).not.toBe(0);
});
