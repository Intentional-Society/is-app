# GitHub — Configuration Reference

Settings made in the GitHub dashboard that are not captured in code.

---

## Repository

- **Org:** Intentional-Society
- **Repo:** is-app (public)
- **Default branch:** main

## Pull request settings

Settings → General → Pull Requests. Enforces the merge-commit default from `docs/strategy-branching.md` at the platform level.

- ✓ **Allow merge commits** — the "Create a merge commit" button. Default merge method; preserves the branch boundary in main's history.
- ☐ **Allow squash merging** — off. Removes the per-PR escape hatch so the merge UI can't collapse a PR's commits.
- ☐ **Allow rebase merging** — off. "Rebase and merge" replays branch commits onto main without a merge commit, losing the branch boundary; disabling it prevents the wrong method being clicked.
- ✓ **Always suggest updating pull request branches** — surfaces an "Update branch" prompt when `main` advances. The prompt's default action merges `main` into the branch, which the strategy avoids; treat it as a reminder to rebase locally rather than as an instruction to click.
- ☐ **Allow auto-merge** — off. "Auto-merge" only waits for _required_ status checks. e2e can't be required today: it triggers on `deployment_status`, which docs-only PRs skip (no Vercel deploy → no event → the required check would never appear → the PR couldn't merge). Re-enable once `e2e.yml` short-circuits docs-only PRs the way `ci.yml` does and becomes a required check.
- **Default merge commit title:** PR title. **Default merge commit message:** PR description. Otherwise the merge commit reads "Merge pull request #N from …" and loses the context the PR body already carries.

`deleteBranchOnMerge` is on — the remote feature branch is auto-deleted whenever a PR merges, regardless of merge method (UI button or `gh pr merge`). The per-PR `--delete-branch` flag on `gh pr merge` is still worth keeping because it also deletes the developer's _local_ branch in the same step; otherwise the local copy lingers as `[origin/X: gone]` until manually pruned. Recreating a branch with the same name after merge is a normal `git checkout -b <name>` — no special handling needed. Apply or audit these via `gh api repos/Intentional-Society/is-app -X PATCH` (fields: `allow_merge_commit`, `allow_squash_merge`, `allow_rebase_merge`, `allow_update_branch`, `allow_auto_merge`, `delete_branch_on_merge`, `merge_commit_title`, `merge_commit_message`).

## Branch protection on `main`

Enforced via a GitHub Ruleset, managed as code in `scripts/update-main-branch-protection.mjs`. Edit the rules there and run `npm run update_main_branch_protection` to push the changes to GitHub. Current rules:

- **PR required** for every change — even solo pushes, so the `pull_request` workflow trigger gates every merge into main.
- **Required status check:** "Lint & Functional Tests". E2E is not required: it triggers on `deployment_status`, which docs-only PRs skip (Vercel's `ignoreCommand` suppresses the deploy), so making it required would block every docs PR forever. Check manually before merging until `e2e.yml` is reworked to short-circuit docs-only PRs the way `ci.yml` does.
- **Branches must be up to date with `main`** before merging (`strict_required_status_checks_policy: true`). Forces the rebase-when-main-moves convention from `docs/strategy-branching.md` — the merge button stays disabled until the branch is rebased and CI passes on the rebased SHA. The rule enforces _up-to-date_, not _via-rebase_; clicking GitHub's "Update branch" button instead would merge `main` in, which the strategy avoids.
- **Force-push blocked** and **deletion blocked**.
- **Zero required approvals globally** — keeps solo work on app code unblocked.
- **Code-owner review required** on paths listed in `.github/CODEOWNERS` (currently `.github/workflows/` and `.github/CODEOWNERS` itself). A CI-secret-touching workflow change can't land without a second codeowner's approval.
- **Repository Admin can bypass per-PR** by ticking the bypass checkbox in the merge box (`bypass_mode: "pull_request"`). Not silent — admin merges that don't tick it still enforce every rule, including codeowner review. Previously was `"always"`, which silently skipped every rule for admins and defeated the codeowner gate; tightened after PR #159 merged without triggering review.

## Related Skills

The `/shipit` Skill (`.claude/skills/shipit/SKILL.md`) reads the required + visible advisory checks via `gh pr checks <N> --watch`, refuses to merge through anything not green (no "Proceed" option), and runs `gh pr merge --merge --delete-branch` — the only merge form the repo accepts. It never passes `--merge-title` or `--body` flags, so the PR title and body land verbatim in `main` history per the `merge_commit_title` / `merge_commit_message` settings above.

## CI workflows

- `.github/workflows/ci.yml` — lint + functional tests, triggers on `pull_request` to main. Spins up the full local Supabase stack via the `supabase` devDependency + `npx supabase start`, then applies Drizzle migrations before running Vitest. Before `supabase start` it adds host ports `54321–54327` to `net.ipv4.ip_local_reserved_ports` so an outbound connection can't take one as its source port and fail the bind with "address already in use"; if `supabase start` still fails, a follow-up step prints the port range and the sockets on those ports (with owning processes, via `sudo ss`; it runs after the CLI's rollback, so empty output means any holder was short-lived, or the failure wasn't a port conflict). Functional tests that hit the DB (e.g. `profiles.test.ts`) run against this stack, matching the dev-box setup exactly.
- `.github/workflows/e2e.yml` — Playwright against Vercel preview URL, triggers on `deployment_status` (fired by Vercel's GitHub integration when a preview deploy completes). Job-level `if:` filters on `environment` ∈ {`Production`, `Preview`} so unrelated GitHub Deployments (e.g. `prod-db`) don't accidentally invoke Playwright with a github.com URL. The job installs only what the specs import: `scripts/e2e-ci-deps.mjs` cuts those packages and their dependencies out of `package-lock.json`, and `npm ci` installs that subset with the lockfile's own versions and integrity hashes. A package a spec newly imports goes in that script's `E2E_CI_DEPS`. The job uses no `actions/cache` for `node_modules` or browsers: `deployment_status` runs from every branch share one cache scope (`refs/heads/`), so an unverified cache written by one branch's run would be restored by every other's.
- `.github/workflows/codeql.yml` — CodeQL static analysis on JS/TS and workflow YAMLs, triggers on PRs + pushes to main + weekly cron. Uses the `security-extended` query pack.
- `.github/workflows/npm-audit-fix.yml` — weekly cron (Tuesdays) + `workflow_dispatch`. Runs plain `npm audit fix --package-lock-only` and opens or refreshes one PR on `chore/npm-audit-fix`, or closes it once `main` no longer needs it. Needs **Allow GitHub Actions to create and approve pull requests** (see Actions settings below). Its `ci.yml` run waits in an approval-required state, because a PR opened with `GITHUB_TOKEN` doesn't trigger workflows directly: click **Approve workflows to run** on the PR. See `docs/strategy-security.md`.
- `.github/workflows/forward-migrate-prod-schema-expansion.yml` — `workflow_dispatch`-only. Applies additive (expand) drizzle migrations to the prod DB ahead of opening a PR, so previews can exercise new code paths against the migrated schema. Bound to the `prod-db` environment (see below) for the reviewer gate. Triggered locally via `npm run prod:db:expand` (uses the current branch). Applies the `drizzle/` folder of the exact commit the reviewer saw, using the migrate script and dependencies from `main`; a push after the review needs a new run. It refuses a branch whose migration journal edits `main`'s entries, runs a `.sql` file that isn't new, or adds an entry dated before `main`'s newest. Contract migrations do NOT use this workflow — they ride the standard merge-to-main path.
- `.github/workflows/skill-creator-drift.yml` — monthly cron + `workflow_dispatch`. Checks the vendored `.claude/skills/skill-creator/` against upstream and opens one tracking issue (labels `dependencies` + `skill-creator-drift`) when upstream has moved. Never edits files. See `docs/doc-skill-creator.md`.
- `.github/workflows/claude-code-review.yml` — Claude Code's bundled `/code-review medium --max-findings 8 --comment` on Opus (medium runs the same review prompt as high with the model at medium effort; the cap of 8 also lowers the review's minimum-findings target from 5 to 4), on every non-draft, non-bot, same-repo PR (opened, synchronize, ready_for_review, reopened). Docs-only PRs (as `scripts/docs-only.mjs` defines them) skip the review, and so does a PR labelled `skip-claude-review`; remove the label and push to review again. Findings land as inline comments, and a summary comment ends with the run's time, cost, permission denials and models. Time, cost and the model list show whether the review actually ran. Before each run, the reviewer's threads from earlier runs on the PR, with replies from owners, members and collaborators, are appended to its system prompt so it doesn't re-raise a settled finding. A new push cancels the review of the previous one. A run that posts no summary (cancelled, timed out, or failed) posts a short "did not finish" notice instead, so every reviewed push leaves one comment. Bot-authored PRs (Dependabot, `npm-audit-fix.yml`) skip it, so the check stays neutral. Authenticates to Claude with the `CLAUDE_CODE_OAUTH_TOKEN` secret, and to GitHub with the job's `GITHUB_TOKEN`, not the Claude GitHub App token, so a PR can test changes to this workflow.
- `.github/workflows/claude.yml` — runs Claude when `@claude` appears in an issue, issue comment, PR review or review comment, and replies in that thread. Same secret.

## Actions settings

Settings → Actions → General → Workflow permissions.

- **Default `GITHUB_TOKEN` permissions:** read. Org-enforced; each workflow declares what it needs in its `permissions:` block.
- ✓ **Allow GitHub Actions to create and approve pull requests** — needed by `npm-audit-fix.yml`. Enabled 2026-10-28 at the org level (Organization → Settings → Actions → General), which switched it on in every org repo; while the org blocks it, the repo-level API call returns 409. The "approve" half can't satisfy the ruleset: the only required review is code-owner review, and `github-actions[bot]` isn't a code owner. Audit via `gh api repos/Intentional-Society/is-app/actions/permissions/workflow` (`can_approve_pull_request_reviews`).

## Environments

- **`prod-db`** — gates write access to the production Supabase database from any `workflow_dispatch` workflow. Configured in Settings → Environments.
  - **Required reviewers:** James (self-approval permitted; this is a single-maintainer setup).
  - **Deployment branches:** `main` only. A dispatched run uses the workflow file of the branch it is dispatched from, so without this a branch could edit the workflow and request the secret. `npm run prod:db:expand` dispatches from `main` and passes the branch as an input.
  - **Environment secret:** `PRODUCTION_DATABASE_URL` — the prod transaction-pooler URL (same value Vercel uses on production deploys, copied from the Vercel project's env).
  - The name is deliberately distinct from "production" to avoid visual collision with Vercel's `VERCEL_ENV=production`, which has its own meaning in `vercel.json`.

## Advanced Security

Enabled in Settings → Code security. All free on public repos.

- **Dependabot alerts** — surfaces advisories for dependencies on the default branch. Open alerts: `/security/dependabot`.
- **Dependabot updates** — weekly automated version-bump PRs, configured in `.github/dependabot.yml` (npm patch+minor batched; github-actions tracked separately). Security advisories still arrive immediately, independent of the schedule.
- **Secret Protection** — combines secret scanning (flags known-pattern secrets already in the repo) and push protection (blocks new commits containing them before they land on the server).
- **Private vulnerability reporting** — lets researchers file reports privately via the Security tab instead of a public issue. Open reports: `/security/advisories`.
- **Code scanning** — CodeQL, see workflow above. Results land in `/security/code-scanning`.
