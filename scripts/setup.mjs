#!/usr/bin/env node
// One-time, idempotent setup for what `npm install` doesn't cover. Add a step
// function and call it from main().

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";

const repoRoot = resolve(import.meta.dirname, "..");

function ensureLefthookInstalled() {
  // The only place hooks get installed: `allowScripts` denies lefthook's
  // postinstall (docs/strategy-security.md).
  const result = spawnSync("npx", ["lefthook", "install"], {
    cwd: repoRoot,
    stdio: "inherit",
    shell: true,
  });
  if (result.status !== 0) {
    console.error("  lefthook install failed — pre-commit formatting will not run");
    printLefthookRecovery();
    process.exit(1);
  }
}

// lefthook declines to install whenever core.hooksPath is set — including when
// the value is the default path git already resolves to — and its own output
// presents --reset-hooks-path and --force as equals. Only the first fits a repo
// whose setup runs a plain `lefthook install`, and lefthook cannot know that, so
// make the call here (#410).
function printLefthookRecovery() {
  const res = spawnSync("git", ["config", "--show-origin", "--get", "core.hooksPath"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  const raw = res.status === 0 && typeof res.stdout === "string" ? res.stdout.trim() : "";
  if (!raw) {
    console.error("  Fix: run `npx lefthook install --verbose` for the detail, then retry `npm run setup`.");
    return;
  }

  // --show-origin prefixes the value with "file:<path>" and a tab.
  const [origin, value] = raw.split("\t");
  console.error(
    `  Cause: core.hooksPath is set to ${value} (in ${origin.replace(/^file:/, "")}).\n` +
      "  Fix: run `npx lefthook install --reset-hooks-path`, then retry `npm run setup`.\n" +
      "  That unsets the key and installs into git's default hooks dir — the one the base worktree and every lane share.\n" +
      "  `--force` also installs, but leaves the key set, so the next `npm run setup` fails here the same way.",
  );
}

function ensurePlaywrightBrowsersInstalled() {
  // Playwright's npm package does not install browser binaries. The e2e suite
  // uses Chromium only, so keep setup lean by installing just that browser.
  const result = spawnSync("npx", ["--no-install", "playwright", "install", "chromium"], {
    cwd: repoRoot,
    stdio: "inherit",
    shell: true,
  });
  if (result.status !== 0) {
    console.error("  playwright browser install failed — e2e tests will not run");
    console.error("  Fix: run `npx playwright install chromium` and retry `npm run setup`.");
    process.exit(1);
  }
  console.log("  Playwright Chromium browser installed/current");
}

function ensureGitBlameIgnoreConfig() {
  // Local blame skips the format-pass commit, as GitHub's does.
  const result = spawnSync("git", ["config", "blame.ignoreRevsFile", ".git-blame-ignore-revs"], {
    cwd: repoRoot,
    stdio: "ignore",
  });
  if (result.status !== 0) {
    console.error("  git config blame.ignoreRevsFile failed (non-fatal)");
    return;
  }
  console.log("  git blame.ignoreRevsFile set");
}

function ensureLocalEnv() {
  const target = resolve(repoRoot, ".env.local");
  const source = resolve(repoRoot, ".env.local.example");
  if (existsSync(target)) {
    console.log("  .env.local already exists — leaving it alone");
    console.log(
      "  (if tests complain about missing keys, run `node scripts/check-env.mjs` to list them, or with `--fix` to append them)",
    );
    return;
  }
  if (!existsSync(source)) {
    console.error("  .env.local.example is missing — cannot create .env.local");
    process.exit(1);
  }
  copyFileSync(source, target);
  console.log("  created .env.local from .env.local.example");
}

// The default stack's host ports. The shadow DB and pooler are never
// host-bound. Lanes get their own reminder from make_lane_inside_worktree, so
// this runs only on default ports. Change these together with ci.yml's
// `ip_local_reserved_ports` step and supabase/config.toml.
const SUPABASE_API_PORT = 54321;
const SUPABASE_BLOCK_SIZE = 7;

// A lane worktree is named "<package>-N" (e.g. is-app-2); the base worktree's
// directory matches the package name. Same signal make-lane-inside-worktree.mjs
// uses to derive the lane.
function isBaseWorktree() {
  const baseName = JSON.parse(readFileSync(resolve(repoRoot, "package.json"), "utf8")).name;
  return basename(repoRoot) === baseName;
}

// make_lane_inside_worktree writes LANE_DEV_PORT into .env.local, so its
// presence means this checkout (the base worktree included, as lane 1) is on
// lane ports.
function isLaneConfigured() {
  const envPath = resolve(repoRoot, ".env.local");
  return existsSync(envPath) && /^LANE_DEV_PORT=/m.test(readFileSync(envPath, "utf8"));
}

function checkWindowsSupabasePortReservation() {
  // The span is inside Windows' ephemeral range. A process holding the API
  // port makes `supabase start` health-check it, get a 404 and roll back
  // (#345). Only recommends the reservation, which needs an elevated shell.
  const blockStart = SUPABASE_API_PORT;
  const blockEnd = blockStart + SUPABASE_BLOCK_SIZE - 1;

  const res = spawnSync("netsh", ["int", "ipv4", "show", "excludedportrange", "protocol=tcp"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (res.status !== 0 || typeof res.stdout !== "string") {
    console.log("  couldn't read reserved ranges via netsh — skipping (advisory only)");
    return;
  }

  // Each data row is "<startPort> <endPort>", sometimes with a trailing "*"
  // marking an administered (admin-added) exclusion — match the two leading
  // numbers and ignore the rest of the line. The union of rows is reserved.
  const ranges = [];
  for (const line of res.stdout.split("\n")) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\b/);
    if (m) ranges.push([Number(m[1]), Number(m[2])]);
  }
  const isReserved = (p) => ranges.some(([s, e]) => p >= s && p <= e);

  // Any bound port in this span grabbed from the ephemeral range breaks
  // startup. 54321/Kong is the worst (silent 404-rollback); the rest fail
  // louder but still fail. List what's still open.
  const open = [];
  for (let p = blockStart; p <= blockEnd; p++) if (!isReserved(p)) open.push(p);

  if (open.length === 0) {
    console.log(`  Supabase ports ${blockStart}–${blockEnd} are reserved — good.`);
    return;
  }
  console.log(
    `  Supabase ports ${blockStart}–${blockEnd} are not fully reserved (open: ${open.join(", ")}).\n` +
      `  Windows can grab one — e.g. ${blockStart}/Kong — and 404-roll the stack on start.\n` +
      `  Reserve the span ONCE in an elevated PowerShell (stack stopped; survives reboots):\n` +
      `    netsh int ipv4 add excludedportrange protocol=tcp startport=${blockStart} numberofports=${SUPABASE_BLOCK_SIZE}\n` +
      `  Details: docs/setup-dev-machine.md`,
  );
}

function main() {
  console.log("Setting up is-app for local development...\n");

  console.log("1. Environment file");
  ensureLocalEnv();

  console.log("\n2. Playwright browser binaries");
  ensurePlaywrightBrowsersInstalled();

  console.log("\n3. Git hooks (lefthook)");
  ensureLefthookInstalled();

  console.log("\n4. Git blame ignore-revs config");
  ensureGitBlameIgnoreConfig();

  if (process.platform === "win32") {
    console.log("\n5. Windows Supabase port reservation (advisory)");
    if (isBaseWorktree() && !isLaneConfigured()) {
      checkWindowsSupabasePortReservation();
    } else {
      console.log("  lane worktree — `npm run make_lane_inside_worktree` prints this lane's reservation command.");
    }
  }

  console.log("\nDone. Next: run `npm run dev` (Docker Desktop must be running).");
}

main();
