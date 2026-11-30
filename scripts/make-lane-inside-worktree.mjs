#!/usr/bin/env node
// Configures the current worktree as an isolated "lane", with its own Supabase
// stack and ports, so worktrees can run dev and tests in parallel. One stack
// per worktree is the only real isolation: the stack is a singleton on fixed
// ports, GoTrue and Storage can't be multi-tenanted, and e2e wipes the DB.
//
// The lane comes from the directory name (is-app → 1, is-app-2 → 2, …). Lane N
// shifts every port by N*100 and renames the Supabase project. Run once, after
// `git worktree add`, `npm install` and `npm run setup`. An unconfigured
// checkout keeps the default ports; making the base worktree lane 1 frees them.
//
// Writes only this worktree's gitignored .env.local:
//   - SUPABASE_PROJECT_ID, the SUPABASE_*_PORT values and the two auth URLs,
//     which the Supabase CLI applies over supabase/config.toml.
//   - NEXT_PUBLIC_SUPABASE_URL, DATABASE_URL, and LANE_DEV_PORT, the dev
//     server's port, which playwright.config.ts reuses.
// Local keys are the same on every stack, so only URLs and ports change.
//
// Flags:
//   --dry-run         print the planned changes; write nothing, touch no git
//   --name=<dirname>  pretend the worktree is named <dirname> (preview/testing)

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";

import { laneAuthUrls } from "./lib/lane.mjs";

const repoRoot = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const nameOverride = args.find((a) => a.startsWith("--name="))?.slice("--name=".length);

// Base ports as committed in supabase/config.toml, each with the env var the
// CLI reads in its place. The env mapping is the CLI's config loader, not
// documented by Supabase (verified on CLI v3.1.0); ensure-supabase.mjs stops
// a lane whose running stack doesn't match it.
const SUPABASE_PORTS = {
  api: { env: "SUPABASE_API_PORT", key: "port", base: 54321 },
  db: { env: "SUPABASE_DB_PORT", key: "port", base: 54322 },
  shadow: { env: "SUPABASE_DB_SHADOW_PORT", key: "shadow_port", base: 54320 },
  pooler: { env: "SUPABASE_DB_POOLER_PORT", key: "port", base: 54329 },
  studio: { env: "SUPABASE_STUDIO_PORT", key: "port", base: 54323 },
  inbucket: { env: "SUPABASE_LOCAL_SMTP_PORT", key: "port", base: 54324 },
  analytics: { env: "SUPABASE_ANALYTICS_PORT", key: "port", base: 54327 },
  inspector: { env: "SUPABASE_EDGE_RUNTIME_INSPECTOR_PORT", key: "inspector_port", base: 8083 },
};
const APP_PORTS = { dev: 3000 };
const LANE_STRIDE = 100;
const MAX_LANE = 9; // N*100 keeps the 5432x block inside 543xx–544xx..552xx

function fail(msg) {
  process.stderr.write(`make-lane-inside-worktree: ${msg}\n`);
  process.exit(1);
}

function git(gitArgs) {
  return spawnSync("git", gitArgs, { cwd: repoRoot, encoding: "utf8" });
}

// `name` is the project name in package.json (the base worktree's dir name
// by convention). The bare name is lane 1; "<name>-N" is lane N. Lane 1 has
// no suffixed form, so a worktree can't claim the base worktree's ports.
const baseName = JSON.parse(readFileSync(resolve(repoRoot, "package.json"), "utf8")).name;
const worktreeName = nameOverride ?? basename(repoRoot);

function parseLane(dirName) {
  if (dirName === baseName) return 1;
  const m = dirName.match(new RegExp(`^${baseName}-(\\d+)$`));
  if (!m) {
    fail(
      `worktree dir "${dirName}" isn't a recognized lane name.\n` +
        `  Expected "${baseName}" (base, lane 1) or "${baseName}-<N>" (e.g. "${baseName}-2").\n` +
        `  Rename the worktree dir to set its lane, or pass --name=${baseName}-2 to preview.`,
    );
  }
  const lane = Number(m[1]);
  if (lane < 2 || lane > MAX_LANE) {
    fail(
      `lane ${lane} out of range (2–${MAX_LANE}); lane 1 is the base worktree ("${baseName}"), and higher lanes would overflow the reserved port blocks.`,
    );
  }
  return lane;
}

const lane = parseLane(worktreeName);
const off = lane * LANE_STRIDE;
const port = (p) => p.base + off;
const devPort = APP_PORTS.dev + off;

// --- supabase/config.toml (read only) --------------------------------------
const configPath = resolve(repoRoot, "supabase", "config.toml");

// Offsets are relative to these base ports, so a base port that changed in
// config.toml must change here too. The (key, value) pair is unique per line.
function assertBasePorts(text) {
  for (const { key, base } of Object.values(SUPABASE_PORTS)) {
    if (!new RegExp(`^\\s*${key}\\s*=\\s*${base}\\b`, "m").test(text)) {
      fail(`expected "${key} = ${base}" in config.toml — has the stack config changed?`);
    }
  }
}

// Lanes configured before the .env.local overrides had a rewritten
// config.toml hidden with --skip-worktree. Only the developer can tell that
// rewrite from real edits, so the conversion is the manual steps in
// docs/strategy-worktree-lanes.md, and this script stops until they're done.
function assertNoLegacyLaneConfig() {
  if (!git(["ls-files", "-v", "supabase/config.toml"]).stdout?.startsWith("S ")) return;
  fail(
    "supabase/config.toml is still flagged --skip-worktree from the earlier lane setup.\n" +
      "  npm run dev:db:stop\n" +
      "  git update-index --no-skip-worktree supabase/config.toml\n" +
      "  git diff supabase/config.toml     # keep any edits beyond project_id, ports and :3000 URLs\n" +
      "  git restore supabase/config.toml\n" +
      "  Then update the branch and re-run this script. See docs/strategy-worktree-lanes.md.",
  );
}

// --- .env.local -------------------------------------------------------------
function setEnvLine(text, key, value) {
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, "m");
  if (re.test(text)) return text.replace(re, line);
  const sep = text === "" || text.endsWith("\n") ? "" : "\n";
  return `${text}${sep}${line}\n`;
}

// Points interactive auth flows at this lane's dev server. ensure-supabase.mjs
// warns when a config.toml change leaves them stale.
function laneEnv(config) {
  const authUrls = laneAuthUrls(config, devPort);
  if (!authUrls) fail("expected site_url and additional_redirect_urls in config.toml's [auth] section");
  return {
    NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${port(SUPABASE_PORTS.api)}`,
    DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port(SUPABASE_PORTS.db)}/postgres`,
    LANE_DEV_PORT: String(devPort),
    SUPABASE_PROJECT_ID: worktreeName,
    ...Object.fromEntries(Object.values(SUPABASE_PORTS).map((p) => [p.env, String(port(p))])),
    ...authUrls,
  };
}

// --- apply ------------------------------------------------------------------
assertNoLegacyLaneConfig();

const envPath = resolve(repoRoot, ".env.local");
let envText;
try {
  envText = readFileSync(envPath, "utf8");
} catch (err) {
  if (err.code !== "ENOENT") throw err;
  fail(".env.local is missing — run `npm run setup` in this worktree first, then re-run this script.");
}

// The working config.toml, so an uncommitted edit counts.
const config = readFileSync(configPath, "utf8");
assertBasePorts(config);
const env = laneEnv(config);

const apiPort = port(SUPABASE_PORTS.api);
const studioPort = port(SUPABASE_PORTS.studio);
const portRows = [
  ["Supabase API / Kong", apiPort],
  ["Postgres", port(SUPABASE_PORTS.db)],
  ["Studio", studioPort],
  ["Inbucket (email)", port(SUPABASE_PORTS.inbucket)],
  ["next dev", devPort],
];
const summary =
  `Lane ${lane}  (project_id "${worktreeName}", port offset +${off})\n` +
  portRows.map(([label, p]) => `  ${label.padEnd(22)} ${p}`).join("\n") +
  `\n  Studio:        http://127.0.0.1:${studioPort}` +
  `\n  Interactive:   npm run dev        (auto-uses LANE_DEV_PORT=${devPort})` +
  `\n  e2e:           npm run test:e2e   (reuses the dev server on ${devPort})`;

if (dryRun) {
  process.stdout.write(
    `[dry-run] ${summary}\n\n[dry-run] would set in ${envPath}:\n` +
      Object.entries(env)
        .map(([k, v]) => `  ${k}=${v}`)
        .join("\n") +
      "\n",
  );
  process.exit(0);
}

for (const [key, value] of Object.entries(env)) envText = setEnvLine(envText, key, value);
writeFileSync(envPath, envText);

process.stdout.write(
  `${summary}\n\nConfigured. Start it with:  npm run dev\n` +
    `If this worktree's stack is already running on other ports, restart it first:  npm run dev:db:stop\n`,
);
process.stdout.write(
  `Windows only — reserve this lane's Supabase ports (admin shell, once):\n` +
    `  netsh int ipv4 add excludedportrange protocol=tcp startport=${apiPort} numberofports=7\n`,
);
