import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// West of UTC, so code that mixes up UTC's date and the member's fails on Linux CI
// too, where the default zone is UTC.
process.env.TZ = "America/Los_Angeles";

const alias = { "@": path.resolve(__dirname, "./src") };
// On Windows, process spawns (git in docs-only.test.ts) and antivirus scans
// contend for CPU when every core runs a worker. The cap leaves a third of the
// cores to them and to Docker, and the timeout allows for a slow spawn. Linux CI
// and macOS keep Vitest's defaults.
const isWin = process.platform === "win32";
const maxWorkers = isWin ? "66%" : undefined;
const testTimeout = isWin ? 30_000 : 5_000;

export default defineConfig({
  test: {
    // .claude/** is excluded because agent worktrees land there; without
    // this, Vitest double-collects the same tests from the worktree copy.
    exclude: ["tests/e2e/**", "node_modules/**", ".claude/**"],
    maxWorkers,
    // `npm run test:coverage`. Counts the functional tests only, so check the
    // e2e specs before calling a file untested.
    coverage: { include: ["src/**"], reporter: ["text-summary", "html"] },
    projects: [
      {
        resolve: { alias },
        test: {
          name: "functional-server",
          environment: "node",
          testTimeout,
          include: ["tests/functional/server/**/*.test.{ts,tsx}"],
          setupFiles: ["tests/functional/server/setup.ts"],
        },
      },
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: "functional-client",
          environment: "jsdom",
          // Loads jsdom once per worker and gives each file a fresh context, so
          // module mocks still don't leak between files.
          pool: "vmThreads",
          testTimeout,
          include: ["tests/functional/client/**/*.test.{ts,tsx}"],
          setupFiles: ["tests/functional/client/setup.ts"],
        },
      },
      {
        // Repo-invariant tests over the team's Claude Code Skills. Pure
        // filesystem reads (no DB, no DOM, no dotenv), so no setup file. Its own
        // project — not folded into functional-server — so a skills contract test
        // has a discoverable home instead of masquerading as a server test.
        resolve: { alias },
        test: {
          name: "functional-skills",
          environment: "node",
          testTimeout,
          include: ["tests/functional/skills/**/*.test.{ts,tsx}"],
        },
      },
    ],
  },
});
