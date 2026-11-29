#!/usr/bin/env node
// Idempotently applies repo-level GitHub settings (a branch ruleset
// protecting main). Re-run after editing the rules below to push the
// changes to GitHub. Requires `gh auth login` with admin rights on
// the repo.
//
// Usage:
//   node scripts/update-main-branch-protection.mjs           # apply
//   node scripts/update-main-branch-protection.mjs --dry-run # print what would be sent

import { spawnSync } from "node:child_process";

const REPO = "Intentional-Society/is-app";
const RULESET_NAME = "main branch protection";
const dryRun = process.argv.includes("--dry-run");

// Branch ruleset for main. Maps to the GitHub REST API request body
// for POST /repos/{owner}/{repo}/rulesets (and PUT for updates).
// https://docs.github.com/en/rest/repos/rules
const ruleset = {
  name: RULESET_NAME,
  target: "branch",
  enforcement: "active",
  // Per-PR bypass, for emergencies. "always" would skip every rule for admins,
  // including the codeowner gate.
  bypass_actors: [
    {
      actor_id: 5, // built-in "Repository Admin" role
      actor_type: "RepositoryRole",
      bypass_mode: "pull_request",
    },
  ],
  conditions: {
    ref_name: {
      // ~DEFAULT_BRANCH tracks whatever the repo's default is, so this
      // doesn't break if main ever gets renamed.
      include: ["~DEFAULT_BRANCH"],
      exclude: [],
    },
  },
  rules: [
    // Block branch deletion and force-pushes on main.
    { type: "deletion" },
    { type: "non_fast_forward" },
    // A PR for every change, so CI gates every merge. No approvals, except a
    // codeowner's on CODEOWNERS paths.
    {
      type: "pull_request",
      parameters: {
        required_approving_review_count: 0,
        dismiss_stale_reviews_on_push: false,
        require_code_owner_review: true,
        require_last_push_approval: false,
        required_review_thread_resolution: false,
      },
    },
    {
      type: "required_status_checks",
      parameters: {
        // Branches must be up to date, so CI verifies exactly what lands.
        strict_required_status_checks_policy: true,
        // Not e2e: docs-only PRs skip the deploy that triggers it, so requiring
        // it would block them. Add it once e2e.yml short-circuits those.
        required_status_checks: [{ context: "Lint & Functional Tests" }],
      },
    },
  ],
};

const body = JSON.stringify(ruleset, null, 2);

if (dryRun) {
  console.log(`Would upsert ruleset "${RULESET_NAME}" on ${REPO}:`);
  console.log(body);
  process.exit(0);
}

function gh(args, opts = {}) {
  const hasInput = typeof opts.input === "string";
  const result = spawnSync("gh", args, {
    input: hasInput ? opts.input : undefined,
    stdio: [hasInput ? "pipe" : "inherit", "pipe", "inherit"],
    encoding: "utf8",
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
  return result.stdout;
}

const list = JSON.parse(gh(["api", `/repos/${REPO}/rulesets`]));
const existing = list.find((r) => r.name === RULESET_NAME);

if (existing) {
  console.log(`Updating ruleset #${existing.id} ("${RULESET_NAME}")...`);
  gh(["api", "--method", "PUT", `/repos/${REPO}/rulesets/${existing.id}`, "--input", "-"], { input: body });
} else {
  console.log(`Creating new ruleset "${RULESET_NAME}"...`);
  gh(["api", "--method", "POST", `/repos/${REPO}/rulesets`, "--input", "-"], { input: body });
}

console.log(`\nRuleset "${RULESET_NAME}" applied to ${REPO}.`);
