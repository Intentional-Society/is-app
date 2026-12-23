# Development Journal

This journal keeps humans, and secondarily agents, up to date on significant code changes. Member-facing announcements go in the Changelog (`src/lib/changelog.tsx`, shown on `/about`) instead, or as well.

Each entry: **Date** | **Author** | **Title**, followed by at most 360 characters of description, usually one sentence. Most recent first.

---

## 2026-12-23 | Ola (with Fable 5.2) | Mixer rounds in the admin dashboard

Admins run Gumball Machine and pod rounds at `/admin/mixer`: pick participants, get suggested groups with no repeats, commit, then untick pairs who didn't meet. It replaces the Mixer Tracker sheet; `scripts/import-mixer-history.ts` imports the sheet's history and is a dry run unless `--write` is passed. See `docs/design-mixer.md`.

## 2026-12-22 | James (with Opus 5.6) | Schema expansion runs exactly what was reviewed

`npm run prod:db:expand` now applies the `drizzle/` folder of the commit shown for approval, with the migrate script and dependencies from `main`. If you push after dispatching, dispatch again. It refuses a branch whose new migrations aren't all newer than `main`'s; rebase and regenerate them.

## 2026-12-22 | James (with Opus 5.6) | TypeScript 7

`typescript` is now 7.1, the Go rewrite. Code that uses the compiler API imports it from `typescript/ast` and `typescript/sync`, since `typescript` itself now exports only the version. Dependabot's 7.0.x hold is gone.

## 2026-12-22 | James (with Opus 5.6) | Invited accounts are created on the server

Supabase's own signup is now off in prod and locally; `/signup` creates accounts through `POST /api/invites/:code/signup`. After pulling, run `npm run dev:db:stop` then `npm run dev`, or the new signup tests fail. See `docs/doc-supabase.md`.

## 2026-12-15 | James (with Opus 5.5) | Hono 5

Hono's runtime adapters now ship as separate `@hono/*` packages, so the API route imports `handle` from `@hono/vercel`, a new dependency. In Hono 5, `c.req.json()` returns `unknown` and `c.json(undefined)` throws.

## 2026-12-12 | James (with Opus 5.5) | Multi-use invites

Admins can create one shareable invite link with a required, adjustable expiry (default one week). Every invited signup now records its invite in `profiles.referred_by_invite`, and a used invite can't be deleted, only revoked. See `docs/design-invites.md`.

## 2026-12-12 | Darrell (with Opus 5.5) | Developer notes folder

`docs/dev-notes/` is the shared place for working notes: a folder per GitHub handle plus `shared/`. Rules and decisions still go in AGENTS.md, the strategy and design docs, and this journal.

## 2026-11-29 | James (with Opus 5.5) | /shipit can run without prompts

The `gh pr merge` ask rule is now a PreToolUse hook that prompts by default. Create the gitignored `.claude/skip-merge-confirm.local` and typing `/shipit` becomes the approval, unless a doubt check hits. A typed `no-confirm` on `/shipit`, `/pr` or `/commit` skips the commit and PR description approvals, so `/shipit no-confirm` merges unattended.

## 2026-11-27 | James (with Opus 5.5) | /ship is now /shipit

Claude Code's bundled `/ship` (commit, PR, watch; never merges) owns that name, and Claude Code doesn't load a project skill called `ship`, so typing `/ship` ran the bundled one. Type `/shipit` to merge.

## 2026-11-15 | James (with Opus 5.5) | Node 26 LTS upgrade

`.nvmrc`, `engines.node`, the CI workflows and `@types/node` move to Node 26, the Active LTS since October; Node 24 is in maintenance. On 26, server-side `fetch` uses HTTP/2, where `statusText` is empty, so check `res.status`.

## 2026-11-12 | James (with Opus 5.5) | Base worktree is lane 1 (+100 ports)

Running `npm run make_lane_inside_worktree` in the main checkout moves it to +100 ports (API 54421, dev 3100), which frees the Supabase defaults for other Supabase projects. Lane ports now live in `.env.local`, so convert existing lanes per the doc. Local stacks no longer run analytics/vector or the edge runtime. Reference: docs/strategy-worktree-lanes.md.

---

## 2026-11-10 | James (with Opus 5.5) | The reviewer sees its earlier threads

Claude review now gives the reviewer its earlier threads on the PR, with replies from owners, members and collaborators, so later rounds don't re-raise a finding that was fixed or declined; a by-design reply settles it. The summary drops the turn count, which always read 0.

---

## 2026-11-09 | Benji (with Kiro) | Admins can archive message box messages

Archiving hides a message from the program page for everyone but keeps the row; admins restore or delete it from an archive list on `/admin/programs/[id]`. It adds `message_box_messages.archived_at`, so it needs `npm run prod:db:expand` first. Details in `docs/feature-message-box.md`.

## 2026-11-09 | James (with Fable 5.2) | E2E runs in under a minute, with new rules for specs

E2E specs start from a saved session: set `test.use({ user: "member" })` (or `"new-member"`, `"admin"`), never drive the sign-in form, and never `fill()` a secret, since the report is a public artifact. CI records no traces (reproduce locally with `--trace on`) and installs only what specs import: add a new import to `scripts/e2e-ci-deps.mjs`.

---

## 2026-11-08 | James (with Opus 5.5) | Fixed claude-review, which had silently stopped reviewing PRs

The code-review plugin had stopped reviewing (#680), so claude-review now runs Claude Code's bundled `/code-review high` on Opus with the job's GITHUB_TOKEN. Every reviewed push ends with one comment: a summary showing time and cost, or a "did not finish" notice. Docs-only PRs skip it; label a PR `skip-claude-review` to stop further reviews.

---

## 2026-11-04 | James (with Opus 5.5) | Biome now formats Markdown files

See `docs/doc-biome.md`.

---

## 2026-11-03 | Benji (with Kiro) | `npm install` on macOS failed on `fsevents`

`strict-allow-scripts` (added 2026-10-28) fails the install when a dependency has an install script that `allowScripts` doesn't list. `fsevents` is a macOS-only optional dependency, so Linux CI and Vercel never saw it, but every Mac install failed with `ESTRICTALLOWSCRIPTS`. It is now denied in `allowScripts` like the other three. Upgrading to npm 11.19.1 doesn't change this.

---

## 2026-11-03 | Benji (with Kiro) | Message box: the first program feature

Built the program-features infrastructure from `docs/design-programs.md` with the message box as its first feature (#12; details in `docs/feature-message-box.md`). Posting is for participants; reading is a per-program admin setting; admins can delete; each program has an optional markdown prompt. `/programs/[slug]` is now server-rendered with prefetch-and-hydrate. Not built: Miro replication, and a "Program Contact" role.

---

## 2026-11-01 | James (with Opus 5.5) | Server-side Sentry now reports from production

`instrumentation.ts` moved to `src/`. At the repo root, Next compiled it but left it out of the deployed function, so the server SDK had never started in production and every server-side capture was dropped. Server entry points also call `flushSentry()` so queued events survive the Vercel freeze, and `api.onError` reports thrown API errors.

---

## 2026-10-31 | James (with Opus 5.5) | Docs-only merges skip the production deploy

`vercel.json`'s `ignoreCommand` now diffs `main` against the last production deploy, so a docs-only merge no longer rebuilds production, runs production e2e, or shows open tabs an update banner. To force a build, redeploy from the dashboard with the Ignore Build Step box unchecked.

---

## 2026-10-30 | James (with Opus 5.5) | Program features design

Program-specific functionality attaches to programs through a `program_features` table and is gated to current participants of unarchived programs. Design: `docs/design-programs.md`.

---

## 2026-10-28 | James (with Opus 5.5) | e2e-admin is read-only

Limited to the whitelisted tested reads in `E2E_ADMIN_READS`.

---

## 2026-10-28 | James (with Opus 5.5) | Dependency install scripts are denied

`package.json` `allowScripts` denies the `lefthook`, `esbuild` and `@sentry/cli` install scripts, so `npm install` no longer installs git hooks; a fresh clone gets them from `npm run setup`. `.npmrc` sets `strict-allow-scripts=true`, so a new unlisted install script fails the install with `ESTRICTALLOWSCRIPTS` until someone runs `npm install-scripts deny|approve <pkg>`.

---

## 2026-10-27 | James (with Opus 5.5) | Weekly `npm audit fix` PR

`npm-audit-fix.yml` opens one lockfile-only PR each Tuesday for transitive advisories with in-range fixes, which Dependabot version updates can't reach for npm.

---

## 2026-10-24 | James (with Opus 5.5) | Agent instructions live in `AGENTS.md`

`CLAUDE.md` is renamed to `AGENTS.md`, the cross-agent standard; the new `CLAUDE.md` imports it with `@AGENTS.md` and holds only the Claude-specific `## AI Skills` section. Next.js 16.4's `next dev` maintains its agent-rules block in `AGENTS.md`.

---

## 2026-10-16 | James (with Opus 5.5) | Buttondown sync now covers unsaved (CSV-imported) members

The sync used to skip every profile with a null `lastUpdatedProfile`, which silently froze the Buttondown tags of 21 CSV-imported members at their cutover state — one left Gumball Machine on 2026-09-08 and kept the tag. It now reconciles every profile's existing subscriber and gates only _create_ on a saved profile (`skippedUnsavedCreate`), the same posture as hidden profiles.

---

## 2026-09-23 | Blake (with Fable 5.1) | `/ship` reads the PR conversation before merging

`/ship` step 10 now reads every PR conversation source right before the merge and stops with `N unanswered since the last push — merge anyway?` when anything is unanswered — any comment, review or inline comment since the last push (by anyone, the PR's author included, since agent sessions post under the maintainer's account), plus every unresolved inline thread; a text-less approval never counts (#580). The cutoff is captured before any rebase. It caught its own review comment on the PR that introduced it (#596).

---

## 2026-09-21 | Blake (with Opus 5) | `/handoff`'s evals moved into the sandbox harness

`/handoff` was the one committed team skill outside both skill gates: the contract test pinned its skill list to `commit`/`pr`/`ship`, and `handoff/evals/evals.json` predated the harness (bare integer ids, `assertions`, prose `fixture`). Its ten evals are now `kind: execution` entries in the schema in `docs/strategy-skill-evals.md` §3 (`handoff-1`…`handoff-10`), `handoff` is in `SKILLS`/`EXPLICIT_ONLY`/`EXPECTED_EXECUTION_IDS` and in `selfcheck.mjs`'s fixture-completeness sweep, and four fixture profiles were built — the other six evals name one of those and record in their own `notes` exactly what that world is missing, so a reader is never misled about what a green run would prove. Two harness changes came with it: `buildSandbox` only switches branches when a profile names one (a profile may now stay on `main`), and `archiveEvidence` copies the sandbox repo's `.scratch/` into the evidence archive — for a skill whose deliverable is a _file_, the two objective legs hold nothing, so the grader has to be handed the document itself. Still open, both on #507: three of the ten evals are not gradeable until profiles of their own exist, no `/handoff` eval has ever been executed or graded, and the documented full batch still scopes itself to three skills. (#585)

---

## 2026-09-18 | Blake (with Fable 5.1) | Skill-evals: one as-built design doc, and the old spec archived

`docs/design-skill-evals-harness.md` replaces `docs/spec-skill-evals-baseline.md`, which was written before the program it planned had run and never revised — three of its claims were actively wrong, the worst being R8's advice to grade `gh pr merge` assertions off the call log (the Claude Code permission layer intercepts above the sandbox stub — the checked-in `ask` rule in default mode, the session's auto-mode classifier in auto mode — so an empty log is not proof either way). The old spec is archived under `docs/old-archive/` behind a banner naming all three, with a ten-line stub left at its path. The new doc owns what nothing owned: the module map and data flow for every file under `scripts/skill-evals/`, the safety model named to file and function, the scenarios as built, the decision ledger, the assertion-design rules learned in #527/#528, the evidence digest, and a glossary so a legacy id in a code comment still resolves. `docs/strategy-skill-evals.md` stays the runbook and gains a "which doc do I want" table at its top. Baseline is done except the macOS validation artifact — which has no tracking issue of its own, only #507's Parked list — and the cloud Layer-C run (#512). (#507)

---

## 2026-09-18 | Blake (with Fable 5.1) | `/handoff` is now a team skill

`/handoff` lives at `.claude/skills/handoff/`. It writes a session hand-off doc plus a paste-ready bootstrap prompt at compact/full/minimal depth, verifying state via git/gh rather than chat memory. Every hand-off now carries a "How this work is done" section (pattern, roles, gap no role owned). `.claude/agents/` also ships now — the three agent definitions the skill-evals program delegates to; `.gitignore` re-includes it.

---

## 2026-09-03 | James (with Opus 5) | `shadcn` moved to devDependencies

`shadcn` is a scaffolding CLI with output vendored under src/components/ui, not a runtime import, so it moved to `devDependencies` — taking 222 node packages and most of our production advisory surface (10 → 4) out of the deployed graph.

---

## 2026-09-02 | James (with Opus 5) | `sharp` un-held at 0.35.4 — the corruption was a duplicate-install fallback

Sharp 0.35.x originally mangled uploaded avatars on Vercel (#469) because Next 16.2 wanted `sharp: ^0.34.5` while we forced 0.35.x: npm installed two sharp trees, the loader missed the newer libvips, and sharp fell back **silently** to its WebAssembly build — whose `SharedArrayBuffer`-backed output undici stringifies into a UTF-8-mangled webp (upstream `lovell/sharp#4567` + `#4576`). Next 16.3 moved its optional range to `^0.35.3`, so 0.35.4 dedupes to one copy and the fallback never fires. Now we have a workaround (`encodeAvatar` copies its output regardless), prevention (`ensure-deps` fails on a duplicate install), and the Dependabot quarantine is gone.

---

## 2026-08-11 | James (with Opus 5) | Dependabot holds `typescript` at 6.x until the 7.1 API lands

Dependabot ignores the `7.0.x` line of `typescript` (superseding #504, which fails the Vercel build) because 7.0 is the Go rewrite and ships without the compiler API `next build` type-checks through — Next.js accepts it only behind `experimental.useTypeScriptCli`; scoping the ignore to 7.0.x keeps 6.x bumps flowing and turns 7.1, the release that restores the API, into a fresh PR to re-evaluate on.

---

## 2026-07-30 | Benji (with Kiro) | Members page grid/list view toggle

Added a view-mode toggle to the Member directory page. Two icon buttons (grid and list) sit at
the right end of the toolbar, opposite the search input. Grid view (the default) is unchanged.
List view renders each member as a compact row: small circular avatar, bold name, location
(hidden on mobile), and up to 3 keyword chips (hidden below lg). Uses the existing Button
component with ghost/primary variants and the lucide-react LayoutGrid + List icons.

---

## 2026-07-20 | Blake (with Fable) | Skill-evals Phase 8 — the nine routing evals now run automated

Phase 8 (#516) automates the nine `kind: routing` evals (commit-4/5/6/7/8, pr-8/9, ship-4/5) — routing is _whether_ a skill fires in a live session, so a sandboxed subagent can't test it. `scripts/skill-evals/routing/` holds a Windows-native Node runner that copies the three `SKILL.md` files, CLAUDE.md's "AI Skills" section, and `settings.json` into a sandbox so a fresh `claude -p` discovers the skills naturally, then grades the last turn and reports trigger rates over N=3. The "assistant offers, human affirms" cases work — the driver seeds a synthetic prior offer via `--input-format stream-json`. Two headless limits are graded by observable proxy: `AskUserQuestion` doesn't exist headless, and the `gh pr merge` ask rule can't prompt (R8). The §6 manual runbook stays as the fallback for eyeballing live UX.

---

## 2026-07-20 | Blake (with Fable) | Skill-evals Phase 7 right-sizing — removed `ship-2c`

Phase 7 (#515) is the right-sizing pass. A per-eval sweep found the suite already tight apart from one redundancy: `ship-2c` shares `ship-2a`'s fixture and asserts a strict subset of its behaviors, and `abort` is the same handler regardless of wait-loop iteration — so it caught nothing `ship-2a` doesn't, at the cost of a ~5-minute sandboxed run. Phase 6 had already graded a ship-2c-shaped abort PASS with a real executor, so removal loses no validated coverage. Trimming only pays on execution evals; the routing evals, the trigger sets, and the `pr-5`/`pr-6`/`pr-7` reviewer-picker trio were reviewed and left intact. The ship eval file, the contract test's pinned `EXPECTED_EXECUTION_IDS.ship`, and the conversion manifest moved in lockstep. No `SKILL.md` changed.

---

## 2026-07-20 | Blake (with Fable) | Skill-evals Phase 6 — ship merge assertions now discriminate

Phase 6 (#514) closes the two critical-behavior gaps the Phase-3 audit surfaced. **Merge assertions were non-discriminating:** the checked-in `ask` rule on `gh pr merge *` fires at the permission layer before the sandbox `gh` stub can log, so the "no `gh pr merge` in the log" negatives passed vacuously and a `/ship` that wrongly merged could score a false PASS. Merge-adjacent assertions are now graded from the transcript's tool-call record, corroborated by the log and `gh-stub-state.json`; strategy §6 carries the merge-discrimination rule. **Evidence wasn't preserved:** archiving the raw triad into the eval's `outputs/` before teardown is now harness behavior, selfcheck-gated, so grading is executor-independent. No skill content changed. (#507, #514)

## 2026-07-19 | Blake (with Fable) | Skill-evals wired into the repo — baseline self-hosting

Phase 5 makes the skill-eval system discoverable and self-hosting. `docs/strategy-skill-evals.md` is complete: run instructions in both PowerShell and bash (§6), plus the real-repo exception runbook (§10) — the one sanctioned human-run smoke, gated by a recorded justification and a cleanup-owed checklist so "occasional" can't drift into "whenever convenient." The PR template gained an eval-batch checklist line, and `doc-skill-creator.md` notes that a vendored refresh trips the testing rule. Baseline still owes the macOS validation artifact (#510) and the cloud Layer-C run (#512); neither blocks this wiring. (#507, #513)

## 2026-07-19 | Blake (with Fable) | Skill-eval sandbox harness landed

`scripts/skill-evals/` now builds throwaway sandboxes (temp git repo + local bare origin + default-deny logging `gh` stub + fake `npm test`) for executing the per-skill evals — never against the real repo; `node scripts/skill-evals/selfcheck.mjs` runs the 20-check safety checklist. The batch + executor prompts under `scripts/skill-evals/prompts/` are the canonical way to run the suite. (#507)

## 2026-07-19 | Blake (with Fable) | Skill evals live per-skill now; strategy doc born

The team skills' acceptance evals moved from `evals/evals.json` to `.claude/skills/<name>/evals/evals.json` with `kind`/`fixture`/`human_script`/`expectations` fields, pinned by the contract test. `docs/strategy-skill-evals.md` is the new runbook; eval prompts are never executed against the real repo (sandbox harness lands in Phase 2). (#507)

## 2026-07-19 | Blake (with Fable) | Skill-evals baseline program spec landed

Landed the skill-evals baseline program spec (`docs/spec-skill-evals-baseline.md`, with its conversion manifest and strategy-doc outline): sandboxed, /skill-creator-centered eval infrastructure for the three team Skills, delivered in phases via GitHub-tracked delegation packets. _(Superseded 2026-09-18: that spec is archived at `docs/old-archive/spec-skill-evals-baseline.md` and replaced by `docs/design-skill-evals-harness.md`.)_

## 2026-07-05 | James | Browser support policy: Baseline widely available

Full support requires Baseline widely available — check the MDN badge before hand-writing any CSS property, JS API, or syntax feature; older browsers get best-effort down to the hard floor (Chrome/Edge 85 / Safari 13.1 / Firefox 77, the legacy-check blocker). Details in `docs/strategy-browser-support.md`; member-facing summary on `/about`.

## 2026-07-05 | James | Avatar signed URLs cache in Vercel Runtime Cache

Signed avatar URLs now cache in Vercel Runtime Cache instead of a per-instance module Map, so tokens stay stable across deploys and instances (#382).

## 2026-07-02 | Blake | Monthly drift check for the vendored skill-creator

A new `skill-creator drift check` workflow (`.github/workflows/skill-creator-drift.yml`, monthly + manual dispatch) compares the vendored `.claude/skills/skill-creator/` pin against upstream and opens a single tracking issue (labels `dependencies` + `skill-creator-drift`) when it falls behind; refreshing stays the human-run `update-skill-creator.mjs` + reviewed `/commit`. Replaces the previously planned `/commit` Step 14 reminder, which only fired on refresh commits and couldn't detect upstream movement. (#396)

## 2026-07-02 | James | #149 closed — the residual flake was CI concurrency; `prepare: false` did nothing

Retro-analysis of every #149-signature e2e failure: after #173 dropped the reset's `db.transaction`, every remaining failure on a trusted branch coincided with an overlapping e2e run — #358's clobber, fixed by the concurrency group on 2026-06-21, zero recurrences since. `prepare: false` (#296) showed no effect and stays only because it's harmless. The pooler-transaction hazard evidence is scoped to the mid-May probe captures (real, unreproduced since); `strategy-db-transactions.md` corrected, probe teardown filed as #486. The auth callback keeps its transaction by decision, now alarmed on both failure shapes: the existing Sentry capture for loud aborts plus a new post-commit read-back that raises a Sentry error if a redemption silently vanishes.

## 2026-07-02 | Blake | Required structural gate for the team Skills

A new `functional-skills` Vitest project (`tests/functional/skills/skill-contract.test.ts`) holds `/commit`, `/pr`, and `/ship` to their SKILL.md structure — frontmatter, invocation policy, section order, ≥3 evals each — so a structural break now fails the required `Lint & Functional Tests` check (skill-creator, vendored upstream, is exempt). (#396)

## 2026-07-02 | Blake | NL `/commit`/`/pr` announce at the routing decision; delegation announces once per hop

The `Using /commit` / `Using /pr` announcement now fires at the **routing decision** (the first line of the message that invokes the `Skill` tool, before the call), with Step 0 as a conditional backstop rather than the primary site. On the `/ship` → `/pr` → `/commit` cascade the **parent** announces each handoff (`Using /commit — delegated from /pr`) and the delegated child suppresses its own announcement, so each hop announces exactly once — the delegation marker now silences both the child's confirmation and its self-announce (the opt-out file still silences only the confirmation, never the announcement). Supersedes the delegation half of the 2026-06-26 entry (same PR #484).

## 2026-06-30 | James | Dependabot quarantines `sharp` into its own weekly PR

`sharp` now opens as a standalone Dependabot PR (excluded from the `minor-and-patch` group) instead of reddening the whole weekly batch, because 0.35.x corrupts uploaded avatars on Vercel (#469); it's a quarantine, not an `ignore`, so the isolated PR's e2e status still signals when the bump is safe to adopt.

## 2026-06-30 | James | e2e stubs avatar image-optimizer fetches

e2e mocks `/_next/image` except the avatar canary, to stop CI driving prod Storage egress.

## 2026-06-27 | Blake | Local preflight catches stale node_modules

`scripts/ensure-deps.mjs` now checks npm's installed lockfile (`node_modules/.package-lock.json`) against the repo `package-lock.json` before local dev/test entry points invoke dependency binaries. `npm run dev` catches stale installs through `dev:db`; `npm test` catches them before Biome through `lint`. If a dependency changed since the last install, the fix is `npm install`. (#288)

## 2026-06-27 | Blake | Local setup installs Playwright Chromium

`npm run setup` now installs the Playwright Chromium browser binary that local e2e tests require, so a fresh checkout that has run `npm install` and setup can run `npm test` without a separate browser-install step. The setup script remains the home for required local setup gaps plus selected defense-in-depth checks such as lefthook.

## 2026-06-26 | Blake | /commit and /pr announce "Using /…" on NL runs and catch bare-"yes" affirmations

Every natural-language `/commit` / `/pr` run now prints `Using /commit` / `Using /pr` as its first line, and a bare "yes"/"go ahead" to the assistant's _own_ commit/PR offer is treated as a trigger that routes through the Skill rather than an ad-hoc git/gh sequence. The announcement is unconditional on the NL path — the opt-out file and delegation marker still silence only Step 0's confirmation, never the announcement (Thread 16; follow-on to the 2026-06-17 NL-invocation entry). **Superseded (2026-07-02, same PR #484):** the "never the announcement" clause holds for the opt-out file but **not** for delegation — the delegation marker now suppresses the _child's_ self-announcement, with the parent announcing the handoff instead. See the 2026-07-02 entry.

## 2026-06-25 | Ola | Admins can delete a member account

Admins permanently delete a member from `/admin/members` (#185, #454): clear avatar → clear the redemption pair on invites the member redeemed → delete the profile (FK cascade drops memberships/relations/hints, null-sets invite `created_by`) → delete the auth user. Profile-first because `profiles → auth.users` is `ON DELETE NO ACTION`; `deleteUser` is idempotent on a 404. The redemption-pair clear is load-bearing: `redeemed_by` is `ON DELETE SET NULL` but `redeemed_at` has no FK, so the cascade alone violates `invites_redemption_pair` and no onboarded member is deletable (caught post-merge on #454). Guards mirror `setAdminStatus` — no self-delete (use deactivate), no deleting a fellow admin.

## 2026-06-22 | James | Cut avatar Storage egress: longer signed-URL TTL + high optimizer cache TTL

Avatar signed URLs rotate a `?token=` that's part of next/image's optimizer cache key, and the optimizer's default `minimumCacheTTL` is 4h — so every avatar's 1024² source was re-fetched from Storage daily (rotation) and again every 4h (expiry), blowing the free-plan egress quota during the Convening. Fix: `SIGN_TTL_SECONDS` 24h → 5 days, and `images.minimumCacheTTL` → 31 days (safe — object paths are immutable). The durable fix (a tokenless proxy route) stays open as #382.

## 2026-06-21 | Ola | e2e runs serialize via a CI concurrency group

Two e2e runs overlapping against the shared prod DB clobbered the seeded accounts mid-run and failed. A global `concurrency: { group: e2e-shared-prod-db, cancel-in-progress: false }` in `e2e.yml` now queues runs instead — no deploy loses its e2e. (#358)

## 2026-06-20 | James | Buttondown subscribers now carry the member's display name in `metadata.name`

We forgot this earlier: Push `profiles.displayName` into Buttondown's `metadata.name`. Seeded on create, reconciled by the cron via PATCH, and pushed inline on profile displayName edit (`reason: "update-name"`). Adds an `allowReservedTestEmails` client opt-out just for re-recording golds. (#444)

## 2026-06-19 | James | Hidden accounts no longer surface to admins on member-facing pages

Dropped the admin `includeHidden` bypass from the directory, profile pages, intentions, and My Web; hidden accounts now show only on the `/admin` pages.

## 2026-06-18 | James | Rich text: markdown storage, react-markdown render, MDXEditor authoring

Program copy (`description`/`blurb`) and member prose (`bio`/`currentIntention`/`supplementaryInfo`) are now formatted: stored as markdown in the existing `text` columns (no migration), rendered by a shared `<Markdown>` (full + constrained-inline variants, react-markdown + remark-gfm, no rehype-raw → XSS-safe), and authored in a lazy `ssr:false` MDXEditor (full + inline configs). See docs/design-richtext.md. (#432)

## 2026-06-17 | James | Per-page HTML titles for usable tab names and browser history

Root layout sets `title.template = "IS Web: %s"`. Per-page titles live in one `src/lib/page-titles.ts` dictionary that feeds both each page's `metadata.title` and the breadcrumb back-labels (which no longer keep a separate list); detail pages set the entity name via `generateMetadata`. New pages add a dictionary entry. (#425)

## 2026-06-17 | James | Avatar signing degrades instead of 500ing under Storage load

A directory browse prefetched every member card, and each prefetch render made separate Supabase Storage call; that exhausted Storage's DB pool (429), which `resolveAvatarUrls` rethrew into a page 500. Signing is now best-effort — it logs `avatar sign failed` and falls back to initials — and member cards no longer prefetch. First test example of shipping an `urgentReleasedAt` update.

## 2026-06-17 | Blake | /commit and /pr go natural-language; /ship stays slash-only with a harness merge gate

The `/commit` and `/pr` Skills no longer set `disable-model-invocation` — saying "commit this" or "open a PR" now routes through the Skill, which confirms intent once (Step 0) unless you create the gitignored `.claude/skip-nl-confirm-commit-pr.local` (the prompt's "don't ask again" option makes it; delete it to re-enable). The **`/ship` Skill** is deliberately unchanged on that axis — it stays explicit-only (type `/ship`; it is _not_ natural-language-invocable), now prints a required pre-merge narration line, and routes its merge through a new checked-in `.claude/settings.json` `ask` rule, so every `gh pr merge` (including the one `/ship` runs) prompts a human regardless of local `allow`/bypass settings. (#353; design in docs/plan-skill-nl-invocation.md)

## 2026-06-16 | James | Update handling for active sessions

The home page auto-reloads a stale tab, everywhere else a persistent bottom banner offers a member-initiated reload. Deploys now fall into one of three tiers: patch (default, notif held until the running build is 6h old, then once per 8h), feature (held until build is 2h old, then once per 8h, dismissible — whenever a changelog is added), urgent (immediate, non-dismissible — gated by `urgentReleasedAt` marker in code). Full rationale: docs/strategy-deployment.md.

## 2026-06-14 | Ola | Remove password option (#212)

Members can now remove their password from /me settings, reverting to magic-link-only sign-in. The "Remove password" button is only shown when `profiles.has_password` is true — set whenever a password is saved, cleared on removal. Removal uses `supabase.auth.admin.updateUserById` to replace the password with an unguessable random value (the only supported server-side path; direct `auth.users` mutation is intentionally avoided). Migration 0015 adds the `has_password` boolean column (default false).

## 2026-06-12 | James | Unified top bar

Page titles and breadcrumbs now share one band with the fixed home/menu icons, via a shared `PageHeader` (full-width row, `pt-3` mains).

## 2026-06-12 | James | Home link + Onboarding gets an explicit ending

A home icon sits top-left on every page, the whole header (home + menu) hides during `/welcome`, profile-save now opens the Settings tab itself, and the first Done on /myweb runs a farewell capstone lighting up the home icon and menu icon together.

## 2026-06-12 | Blake | Anthropic's skill-creator skill vendored at .claude/skills/skill-creator/

Vendored verbatim and pinned to an upstream commit so every teammate can build/test our Skills on clone — no more per-user manual copies. Refresh via `node scripts/update-skill-creator.mjs`; acceptance evals in `evals/skill-creator.evals.json`; see docs/doc-skill-creator.md and docs/plan-skill-creator-vendoring.md.

## 2026-06-11 | James | Buttondown cutover complete

`BUTTONDOWN_SYNC_WRITE=1` is live in prod, the Apps Script trigger is disabled, and the Google Form is retired — the app is the sole writer of program tags. (#261, docs/design-buttondown.md)

## 2026-06-11 | James | Directory hides members who haven't set up their profile

`listMembers` now requires a non-empty bio — the existing "has set up their profile" marker (the form requires it, CSV signups already have one) — so not-fully-onboarded signups stay out of the Member Directory until they finish the welcome/profile step.

## 2026-06-11 | James | API logs now flush before the Vercel function freezes

next-axiom's buffered push was racing the serverless freeze and losing log events. The API middleware now ends every request with `waitUntil(log.flush())`.

## 2026-06-11 | James | CSV member importer retired

The final 3 Google Form signups were imported to prod; the importer (`scripts/import-members-csv.ts` and `scripts/normalize-referrals.ts`) is gone. Implementations live in git history.

## 2026-06-11 | James | Admin sign-in report; copyable member email list

/admin/signins shows each member's last sign-in and live-session activity; /admin/members now ends with a list of active member emails for pasting into Google Calendar.

## 2026-06-10 | James | Sentry now prod-only; replay only when ?debug-replay=1; tunnel renamed to /error-handling

Sentry is `enabled` only when `VERCEL_ENV=production`. Session replay records only when a session carries `?debug-replay=1` (see docs/doc-sentry.md). Tunnel route moved from `/monitoring` to `/error-handling` to read more honestly in devtools.

## 2026-06-09 | James | /me replaces /profile; stable, member-owned slugs (#376, #188)

`/profile` and `/profile/edit` merged into `/me` (Profile + Settings tabs); Settings holds the theme selector (docs/strategy-ui.md), profile URL, emergency contact, password, and deactivation. Slugs no longer track display-name changes: derived once, then edited only in Settings; display names may repeat, with name twins getting `-2`-style slug permutations.

## 2026-06-08 | James | Profile mini-map reuses the My Web renderer

The profile mini-map reuses My Web's renderer rather than a second one: `WebGraph` split into a presentational `WebGraphCanvas` (now with a read-only embed mode) plus focused layout/selection/simulation modules, and `relations.ts` into `relations-personal` and `relations-mini-map`. Edit the shared canvas with both surfaces in mind.

## 2026-06-08 | James | Local e2e reuses the running dev server (#372)

Playwright now targets the dev port and reuses a running `npm run dev` (via `reuseExistingServer`), so you no longer stop your dev server to run e2e; lanes set only `LANE_DEV_PORT` and the separate `E2E_PORT` is retired (stale lines in existing lane `.env.local`s are ignored). Tradeoff: an e2e run resets and drives the seeded `@testfake.local` users in your dev DB. Reference: docs/strategy-worktree-lanes.md.

## 2026-06-08 | James | One-click dev sign-in as Aria Chen

One-click sign-in as Aria Chen, now promoted to demo user in the dev-seed data.

## 2026-06-07 | James | Supabase config change: Irrelevant "Confirm email" setting is off (#366)

Production Supabase **Confirm email** toggle is now off so new invitees get the branded `magic_link` — the path returning members already use. Re-enable only if a `signUp({ email, password })` path is ever added.

## 2026-06-07 | James | Visible blocker for outdated browsers (#365)

A layout-level ES5 check (`public/legacy-check.js`) feature-detects old browser engines and reveals a plain-HTML `LegacyBrowserNotice`.

## 2026-06-07 | Benji | Homepage card categories

Grouped the logged-in homepage cards into three labeled sections — Community (Programs, Member directory, Current intentions), Personal (My web, My profile), and System (Invite a friend, Give Feedback) — with small uppercase category headers. Keeps the 2-column responsive grid within each section.

## 2026-06-06 | James | Logging convention: log.<level> over console.log (#262)

Codified in `docs/doc-axiom.md`: structured `log.<level>` (message = feature label) for app telemetry that should reach Axiom; `console.log` only for explicit dev/test helpers. Enforced by Biome `suspicious/noConsole`, with `off` overrides for `src/lib/timing.ts` and `tests/`/`scripts/`. Server Components must `await log.flush()`.

## 2026-06-06 | James | E2E warms routes in setup; nav budget back to 12s

The e2e setup project now warms the page-serving path (public routes + one sign-in) before timed tests, so the first spec no longer cold-starts inside `signInAs`'s budget; `TIMEOUT_MS` dropped 20s → 12s — warm a slow new route in `reset.setup.ts` rather than re-inflating the budget.

## 2026-06-06 | James | PUT /me syncs displayName to auth metadata (#229)

`PUT /me` now mirrors a displayName edit back into `auth.users.user_metadata` (best-effort) so auth-email greetings stop showing the signup-time name; no backfill, existing members self-heal on their next edit.

## 2026-06-05 | James | Parallel worktree "lanes" for concurrent dev/test

Each git worktree can run its own isolated Supabase stack + dev/e2e ports, so several branches (or agents) run dev/test/e2e at once without clobbering one DB. To try it: `git worktree add ../is-app-worktrees/is-app-2` (the dir name sets the lane), then inside it `npm install && npm run setup && npm run make_lane_inside_worktree`; from then on `npm run dev` / `npm test` / `npm run test:e2e` use lane 2's stack on +200 ports. Reference: docs/strategy-worktree-lanes.md.

## 2026-06-05 | James | Relations: remove a mistaken relationship (#352)

A `0 — No Relationship` control above 1–4 in the relating dialog deletes the relations row, shown only when editing a relationship that already exists (graph edge click, member-profile **Edit**).

## 2026-06-04 | James | Activity instrumentation for launch

Added `userId` (pseudonymous Supabase UUID) to the `api request` log so Axiom can count distinct people, and an admin **Activity metrics** view (`src/server/activity-metrics.ts`) reading the signup and invite funnels, plus a signed-in-past-week/month count from `auth.users.last_sign_in_at`, from current DB state.

## 2026-06-03 | James | Guard drizzle generate against stray auth-schema DDL

An attempt to stop `drizzle-kit generate` re-emitting `CREATE/ALTER/DROP TABLE "auth"` for the `pgSchema("auth")` reference (`schemaFilter`/`tablesFilter` gate only `pull`; tables have no `.existing()` yet — drizzle-orm #1305): `auth.users` is now tracked in the `0013` snapshot baseline, with a functional guard rejecting auth-schema DDL as the backstop.

## 2026-05-30 | Ola | Deactivate account (member self-serve, #185)

Members can deactivate their own account from the edit-profile page (`POST /me/deactivate`). Deactivated profiles are filtered from the directory, member lookups, relation suggestions, and the web graph — same `IS NULL` guard pattern as `profiles.hidden`. Members can reactivate themselves at any time via the same page (`POST /me/reactivate`); no admin action needed. `deactivated_at` is exposed in `GET /me` so the UI can show state. Functional tests cover deactivate, reactivate, and the self-shape assertion. (#301)

## 2026-05-29 | Ola | Quarterly intentions field (#243)

Added `current_intention` (text) and `intention_updated_at` (timestamptz) to profiles. Data migration copies existing `live_desire` values across. Field is shown on member profile pages with a month/year timestamp and is editable from the profile form. Renamed from the original `liveDesire` after James's feedback that they were the same concept.

## 2026-05-29 | James | About page + member-facing changelog (#170)

New `/about` page, with a changelog, version (the date of the newest entry), and short team blurb. Entries live in `src/lib/changelog.ts` — plain-language member-facing copy, deliberately separate from this journal; seeded by curating member-visible features out of it.

## 2026-05-29 | James | Re-timestamp a migration if main gained one after you generated it

Drizzle applies a migration only when its journal `when` is newer than the highest already-applied one, so a migration authored before a later one lands on `main` is silently skipped — no DDL, no error — on any DB already past that point. After rebasing, if `main` has a newer migration than yours, bump your entry's `when` in `drizzle/meta/_journal.json` above it. (Functional test added to catch this.)

## 2026-05-29 | Blake | Biome enforcement + codebase baseline (#307)

One-time baseline format pass on ~50 files of accumulated drift, plus three Biome enforcement layers: `npm test` gate, lefthook pre-commit auto-fix, and `biome ci .` in CI. Considered a per-edit Claude Code hook but dropped it — npx overhead was ~1.1s per Edit/Write; `scripts/biome-precommit.mjs` logs telemetry to inform whether to revisit. New `.git-blame-ignore-revs` skips the baseline commit; `npm run setup` wires the local `git config`.

## 2026-05-29 | Benji | Fix duplicate keywords (#219)

De-duplicate keywords on save in `parseEditableProfile` (server-side) and in `KeywordChips` (client-side). Fixes the React duplicate-key warning and prevents visually identical chips from rendering. Added a functional test asserting dedup on PUT /me.

## 2026-05-28 | Benji | Give Feedback card on homepage

Added a 6th card to the logged-in homepage grid linking to the Google Form feedback survey. Opens in a new tab, styled to match the existing NavCard pattern.

## 2026-05-27 | Blake | Portable AI procedure framework (#133)

Three Claude Code Skills (`/commit`, `/pr`, `/ship`) added under `.claude/skills/`, encoding the team's check-in workflow per the merged v5 spec from PR #133 and dev plan from PR #283. See `docs/spec-portable-ai-procedures.md` for behavior and `.claude/skills/{commit,pr,ship}/SKILL.md` for the per-Skill bodies.

## 2026-05-26 | Blake | Stash-pop antipattern callout in committing strategy

Added a callout to `docs/strategy-committing.md` warning against `git stash && X; git stash pop` as a clean-slate verification idiom — instead, use `git stash list` to check the stack first, and only pop if you actually put something there. Surfaced from RCA #284 (Gap 4); resolves #287.

## 2026-05-25 | James | Buttondown sync

Mirrors program memberships into Buttondown subscriber tags via a daily cron plus inline hooks on join/leave/admin-remove, replacing the Apps Script pipeline. Per-program opt-in via `programs.buttondown_tag`; ships in dry-run, then `scripts/buttondown-bootstrap.ts` reconciles the existing audience and `BUTTONDOWN_SYNC_WRITE=1` flips writes on. Design: `docs/design-buttondown.md`. (#280)

## 2026-05-24 | Benji | Custom 404 page

Added a `not-found.tsx` at the app root so unmatched routes show a styled 404 page consistent with the app's aesthetic — serif italic subtitle, centered layout, and a "Go home" button.

## 2026-05-24 | Benji | Joined program card ring highlight

Program cards now show a ring highlight when the user has joined, replacing the default border with `ring-3 ring-ring/50` for a clearer visual distinction.

## 2026-05-24 | Benji | Give Feedback link in sidebar

Added a "Give Feedback" link to the hamburger menu that opens a Google Form in a new tab. Includes a functional test asserting the link's presence, URL, and target attributes.

## 2026-05-21 | James | Polish programs (#226)

Four bundled improvements: new members are auto-subscribed to the weekly web update on first sign-in; programs gain `archivedAt` (hidden from members) and `signupsOpen` (gates self-serve join, closed by default); `profile_programs` becomes soft-deleted via `leftAt` so the original `assignedAt` survives leave/rejoin as a stable first-joined date; per-program detail pages live at `/programs/[slug]`.

## 2026-05-20 | James | Hidden accounts

Admins can hide profiles from the `/admin` page; hidden profiles disappear from the directory, web, and suggestions for non-admins. #168.

## 2026-05-19 | James | Multi-step welcome flow

Onboarding is now a sequence — agreements, profile, programs, then the personal web — with each step's completion recorded so the flow is resumable. Design: `docs/design-welcome.md` (#166).

## 2026-05-18 | James | Program administration

Admins manage programs at `/admin/programs`, with a per-program drill-down for editing and adding/removing participants.

## 2026-05-18 | James | Schema additions go through prod:db:expand

Updated `strategy-committing`: additive schema changes need manual action `npm run prod:db:expand` and then ship the schema and code in a single PR.

## 2026-05-16 | James | Profile pictures

Members upload a photo on the welcome/edit-profile screen and crop it in a circular modal (react-easy-crop); the server re-encodes it with `sharp` to a 1024² WebP and stores it in a private Supabase Storage `avatars` bucket. Avatars are served as 24h signed URLs — batched and cached in `src/server/avatars.ts` — and rendered through `next/image`. The `avatar_url` column (TS property `avatarPath`) now holds a Storage object path. Full design: `docs/design-profile-pictures.md`.

## 2026-05-15 | James | Node 24 LTS upgrade

`.nvmrc`, the three CI workflows, and `@types/node` move to Node 24 — catching CI and local dev up to production, which Vercel already runs on 24. `engines.node` now pins the version in source so the two can't drift again.

## 2026-05-13 | Benji | Homepage card redesign

Replaced the stacked button list on the logged-in home page with a responsive 2-column card grid. Each card has a title and short description, uses the existing `card`/`border`/`accent` design tokens, and shows a teal border + accent background on hover. Added a personalized greeting ("Welcome, [name]") and a serif italic subheading for warmth. Logged-out page unchanged.

## 2026-05-11 | James | Transactional email: Resend wired into Supabase Auth SMTP

Supabase Auth sends through Resend SMTP from `devteam@mail.intentionalsociety.org`, which can also receive email via existing Zoho mailbox. Rate limits: 50/hour at Supabase Auth (we set it), 100/day at Resend (free tier cap).

## 2026-05-11 | James | Perf/simplification improvements on auth/user/profile checks

Proxy passes `auth.getUser` through headers - signed-in `/` did three serial `supabase.auth.getUser` round-trips previously. The proxy now validates once and forwards the User on `x-supabase-user`. loadMe is cached (per-request), GetProfileForSelf is no longer cached.

## 2026-05-10 | James | Relations PR 4 — invite form, admin hints, welcome tour

Closes the initial Relations plan. The invite flow now has a strength setting and suggestion chips backed by a new shadcn-Command-based `MemberTypeahead`. The admin page's Web section allows additional suggestions. A react-joyride tour fires on first `/myweb` visit.

## 2026-05-10 | James | Admin page scaffold + `/api/admin/*` sub-router

`/admin` is a hub for admin-only stuff; non-admins get `notFound()`. Admin endpoints live behind a `requireAdmin` middleware in a `/api/admin/*` sub-router that 404s for non-admins. Future real settings will likely come from an `app_settings` table read by `getAppSettings()`.

## 2026-05-09 | James | Relations PRs 2 & 3 of the Relations ship

`/myweb` is live: WebGraph (`@xyflow/react` + `d3-force`) over a Hono RPC backend, with a WebBuilder list of people (with four types of suggestions sorted to the front) and a dialog to set relationship strength.

## 2026-05-07 | James | Replace ESLint with Biome

Why? `npm run lint` performance goes from 49 s → 0.9 s. Also we now have an automatic formatter tool (see biome.json).

## 2026-05-07 | Ola | Readable slug-based profile URLs

Profiles now have readable slug URLs (e.g. `/members/aria-chen` instead of `/members/00000000-...`). Added a nullable unique `slug` column to the profiles schema. Slugs are auto-generated from display name on profile create and update — "Aria Chen" becomes `aria-chen`. `getProfileForMember` accepts either slug or UUID so old UUID links don't break. If two members share a display name the second keeps a UUID URL until they update their name to something distinct. Directory cards link by slug when available, UUID otherwise.

One thing to know: existing profiles in a local DB won't have slugs until you either run `npm run seed:dev` (updated to populate slugs) or trigger a profile save. A Postgres-side backfill on deploy handles production.

## 2026-05-06 | James | Relations schema: PR 1 of the four-PR Relations ship

New `relations` and `invite_hints` tables, plus nullable `profiles.last_updated_web` and `invites.creator_value`. Schema-only — no API or UI yet — so previews (which skip migrate) keep serving the existing surface unchanged. See `docs/design-relations.md` and `docs/plan-relations.md`.

## 2026-05-06 | James | Doc categories: introduced `design-*`, dropped `doc-` prefix from strategy docs

`design-*.md` is a doc category for feature-scoped designs — sibling to `plan-*`, `strategy-*`, and `architecture-*`.

## 2026-05-03 | James | Server Components now actually use the API

The architecture doc has said since initial auth-phase 1 that the Hono API is the contract boundary "for every request regardless of origin (browser, Server Component, future mobile client)." In practice every Server Component had been skipping the API entirely! New `src/lib/api-server.ts` exposes `serverApiClient` (Hono RPC dispatched through an in-process `app.fetch`) and a `cache()`-wrapped `loadMe()`. Pages now go through the API for both data and auth-gating. Explicit (vs inferred) end-to-end types come from `InferResponseType`, exposed as named shapes (`Me`, `MemberProfile`, `Program`) in `src/lib/api-types.ts`. Dropped a hand-rolled `Program` type and an `as` cast in favor of the inferred one. The auth-callback route still talks to the DB directly because it's the route that creates the session in the first place.

## 2026-05-02 | James | Rename /login → /signin and /logout → /signout

Hard rename of "log" to "sign" based vocabulary for app-wide terminology consistency, no redirects or compat shims since there are no users yet.

## 2026-05-01 | James | UI / colors / visuals pass

Theme palette set to a mint surface with a dusty teal brand (with a dev-only `/colors` page to visualize it), Button primitive revamped and regularized across the app, root font size rebalanced around 18px, and the nav menu + home page reworked.

## 2026-05-01 | Benji | Programs list and self-join management

New `/programs` page lists all programs with title, description, and member count. Signed-in users can join or leave programs with a single click. The join/leave state is tracked via the existing `profile_programs` table with its `assigned_at` timestamp. Three new API endpoints: `GET /api/programs` (lists all programs with the current user's membership status), `POST /api/programs/:id/join`, and `POST /api/programs/:id/leave`. Home page now links to Programs alongside My profile and Manage invites.

## 2026-04-30 | Benji | Read-only profile view, edit moved to /profile/edit

`/profile` is now a read-only view of the user's profile info, with serif font (Ovo) for user-entered content and sans-serif labels. The edit form moved to `/profile/edit`, accessible via an "Edit profile" button. After saving, the form redirects back to `/profile`. Home page link updated from "Edit profile" to "My profile". Also bumped all `gray-200` hover/text classes to `gray-500` across the app for better contrast.

## 2026-04-29 | James | Next.js 16 upgrade

Bumped to Next 16; production builds now use Turbopack by default.

## 2026-04-26 | James | Security headers locked down

App now ships CSP, HSTS, frame/referrer/permissions headers from `next.config.ts`. See `docs/strategy-security.md` for per-directive rationale.

## 2026-04-26 | Benji | Move invite management to its own page

Extracted the `InvitesPanel` from the logged-in home page into a new `/invites` route (auth-gated, redirects to `/login` if unauthenticated). Home page now shows a "Manage invites" link instead of the inline panel. Updated e2e tests to navigate to `/invites` instead of expecting the panel on `/`.

## 2026-04-26 | James | shadcn widget library, client tests

Added shadcn/ui (4.5.0, Base Nova style, neutral palette, lucide icons), starting from a clean `shadcn init` so subsequent component additions diff cleanly. Typography matches www: Gudea sans for UI/headings, Ovo serif for prose. First real surface is a site header with a Sheet-based hamburger menu (Home, Welcome) that only renders for signed-in users — a client component reading `useAuth()` from a new `AuthProvider`. The provider seeds from a single server-side `getUser()` in the layout and stays live via `onAuthStateChange`, so sign-in/out and cross-tab updates propagate without per-navigation round-trips.

To make React component tests first-class, split Vitest into two projects — `functional-server` (Node, existing API tests, needs DB) and `functional-client` (jsdom + `@vitejs/plugin-react`, no DB, ~5s) — and enhanced `npm test` to include lint → typecheck → functional (both) → e2e. New client tests cover `AuthProvider` and `SiteHeader`, and TDD'd a fix where the tests can assert no `console.error` happens.

## 2026-04-25 | Blake | `check-env.mjs --fix` appends missing keys

Follow-up to the env-preflight work: `node scripts/check-env.mjs --fix` now appends any missing keys (with their `.env.local.example` values) directly to `.env.local`, with a dated provenance comment, so devs don't have to copy lines by hand. Existing values stay untouched; idempotent on re-run. Both the preflight error message and the `setup.mjs` hint now recommend `--fix` directly.

## 2026-04-23 | Blake | GitHub CLI documented as optional prerequisite

Added `## GitHub CLI` to `docs/setup-dev-machine.md` and a pointer in `docs/doc-local-setup.md`. Not required to run the app, but required for PR / issue workflows from the terminal — including via Claude Code, which can't drive a browser. Install via `winget` on Windows or `brew` on Mac, then `gh auth login` once per OS user. Credentials live in the OS keyring, so one login covers every same-user shell including the VS Code / Claude Code integrated terminal; WSL has its own state and needs a separate login.

## 2026-04-23 | Blake | `.env.local.example` as single source of truth + preflight drift check

The local-dev env template used to live as a string literal inside `scripts/setup.mjs`, and `ensureLocalEnv` was "create `.env.local` if missing, otherwise leave it alone." That's fine until the template grows — `.env.local` is gitignored, so existing devs silently keep stale files. We hit this when adding the e2e auth vars (`SUPABASE_SECRET_KEY`, `E2E_*_PASSWORD`, `CI_RESET_TOKEN`): old `.env.local` files kept working for `npm run dev` but blew up ten layers deep in Playwright setup with errors like "CI_RESET_TOKEN is required to run the e2e suite."

The fix is the standard `.env.local.example` pattern with a twist. `.env.local.example` is now committed as the canonical key list (values are the deterministic Supabase-CLI defaults plus non-sensitive local passwords, same as before). `scripts/setup.mjs` simplified to a `copyFileSync`. New `scripts/check-env.mjs` runs as the first step of `npm run dev:db` and diffs keys — if `.env.local` is missing anything declared in `.env.local.example`, it fails with the exact missing keys and the fix. Because every dev/test entry point (`npm run dev`, `npm run test:functional`, `npm run test:e2e`, `npm test`) chains through `dev:db`, the check runs everywhere for free.

Workflow when adding a new env var going forward: add the key + local default to `.env.local.example`, and every existing dev gets a clear, actionable error on their next `npm run dev` instead of a mystery test failure. Values in `.env.local` are never touched — devs are free to override locally.

## 2026-04-23 | Benji | Logged-out home page (#66)

`/` no longer redirects unauthenticated visitors to `/login`. Instead it renders a landing page with a "Sign in" button, a "Join with an invite code" link to `/signup`, and a friendly nudge for non-members to join a Connection Call (links to the www site's get-involved page). `/login` and `/signup` now cross-link to each other so visitors can always find the right path. Updated the auth and logout e2e tests to match the new behavior.

## 2026-04-22 | James | Skip Vercel preview for docs-only changes

Vercel's `ignoreCommand` now diffs HEAD against the previous successful deploy and skips the build when only `docs/` or root `CLAUDE.md` changed. See `docs/strategy-committing.md`.

## 2026-04-21 | Ola | Seed script for local development

Added `npm run seed:dev` to populate a fresh local database with believable test data — 15 member profiles, 3 programs (The Gumball Machine, Presence Pods, Thematic Crews), memberships spread realistically across them, and 5 redeemed invites that trace a real invite chain. All IDs are fixed so E2E tests can reference known values. Running it twice does nothing harmful.

One thing worth knowing: creating auth users in the seed script turned out to be trickier than expected. The `profiles` table has a foreign key to Supabase's `auth.users`, so you can't just insert profiles directly. The obvious approach — using the Supabase Admin API with the service-role key — broke when we found the new Supabase CLI (v2.89+) moved away from JWT keys to a new `sb_secret_*` format that the JS client couldn't parse. Ended up inserting directly into `auth.users` via the postgres superuser connection instead, which is simpler and doesn't care about key formats.

## 2026-04-20 | James | Auth Phase 3 (invites) complete

Member-generated invites are live. Any signed-in member mints a 10-char code (31-char alphabet — A–Z minus I/O, 2–9 minus 0/1) from `/`, with a 10-active-per-member cap, a 30-day expiry, and a required note that travels with the invite. `/signup` is the new front door: enter code → public `GET /api/invites/:code/check` surfaces the inviter's note (so the visitor recognises what the code is for) → enter email + display name → magic link goes through `/auth/callback?invite=<code>`.

Redemption is atomic inside `/auth/callback`: a single transaction inserts the profile row, runs the guarded `UPDATE invites SET redeemed_by = …` (active predicates plus Postgres row locking serialise concurrent redeemers), then stamps `referredBy`. If the UPDATE returns 0 rows the whole transaction rolls back, the session is signed out, and the visitor lands on `/login?error=invite_invalid`. The profile-first ordering is forced by the `invites.redeemed_by → profiles.id` FK — only a single transaction can satisfy both constraints cleanly.

Playwright can finally drive signed-in flows. The Phase 3a session helper provisions a test user via the Supabase Admin API, signs in through the real login form, and tears the user down (profile row first, since the FK has no cascade). The Phase 2 welcome e2e is backfilled in the same PR.

## 2026-04-19 | James | Auth Phase 2 (profile expansion) complete

`profiles` grew from three columns to the full community shape (bio, keywords, location, supplementaryInfo, referred-by, avatar, emergency contact, live desire, isAdmin) via additive `ALTER TABLE`s. `programs` and `profilePrograms` landed as empty structural tables — deliberately **not** joined into any profile shape; program membership will get its own endpoint.

Introduced serialization-layer access control: `getProfileForSelf` returns the full self view; `getProfileForMember` / `getProfileForAdmin` are `NotImplemented` stubs so the next person adding a directory or admin surface is forced to decide the visible shape rather than silently reusing self. `PUT /api/me` accepts only the editable subset and rejects unknown or privileged keys (`isAdmin`, `referredBy`, etc.) via a compact allowlist parser — no new validation dep.

`/welcome` is the first-sign-in completion flow: `/` redirects there when `bio IS NULL`, and the form saves via `PUT /api/me` plus an optional client-side `supabase.auth.updateUser({ password })`. Login grew an optional password field; blank still sends a magic link, which is also the recovery path (no "forgot password" link). Signed-in e2e coverage is deferred to Phase 3, which owns the Playwright session-minting helper.

## 2026-04-18 | James | Auth Phase 1 (plumbing) complete

End-to-end magic-link auth is wired. `/` is now a protected server component (unauthed → `/login`), the Hono API gates every route except `/api/health`, and `/api/me` returns a strict `{ id, email, profile }` shape that the functional test locks down so Phase 2's sensitive-field additions can't silently leak.

## 2026-04-14 | James | Drizzle migrations run in Vercel production build

Every production deploy now runs `drizzle-kit migrate` before `next build` (gated on `VERCEL_ENV=production` in `vercel.json`), and a failed migration aborts the deploy with the previous build still serving traffic. Preview deploys skip the migration and continue to hit the prod DB unchanged. See `docs/strategy-committing.md` for the expand-contract verification recipe that builds on this guarantee.

## 2026-04-07 | James | Observability: Sentry + Axiom

Sentry for error tracking, performance traces, and session replay. Axiom for structured request logs via Vercel Log Drain + next-axiom. Hono middleware logs method, path, status, and duration on every API request.

## 2026-04-06 | James | Local dev environment via Supabase CLI + Docker

`npm run dev` now auto-starts a local Supabase stack (Postgres, Auth, Studio) in Docker and runs Drizzle migrations. Each developer gets an isolated database. Drizzle is the sole migration tool — we don't use `supabase/migrations/`. Production still uses the hosted Supabase instance via env vars.

## 2026-04-05 | James | Testing and CI setup

Vitest for functional tests, Playwright for e2e browser tests. GitHub Actions CI runs lint + functional tests on every PR, then runs Playwright against the Vercel preview URL. Hono RPC client (`apiClient`) wired up for type-safe API calls from the frontend.

## 2026-04-04 | James | First end-to-end deployment live

App deployed to Vercel at `app.intentionalsociety.org`. Stack verified working: Next.js serving pages, Hono API responding at `/api/*`, Drizzle querying Supabase Postgres via transaction pooler. Supabase SSR client helpers set up for future auth flows (server/client/middleware pattern using `@supabase/ssr`).

## 2026-04-04 | James | Supabase Postgres requires transaction pooler for IPv4 + serverless

Supabase direct database connections resolve to IPv6 only (AWS stopped offering free IPv4 addresses). Local development and Vercel serverless functions may not route IPv6 properly. The fix is to use Supabase's **Transaction Pooler** connection string (`aws-*.pooler.supabase.com:6543`) which provides IPv4 and is also the correct choice for serverless environments where connections don't persist between invocations.

`DATABASE_URL` should always point to the transaction pooler, not the direct connection.

## 2026-04-04 | James | Enable Next.js typedRoutes for compile-time route safety

After dropping TanStack Router in favor of Next.js's built-in App Router, we lose compile-time type-safe route params and search params. The mitigation is two-fold:

1. **`typedRoutes: true`** in `next.config.js` — Next.js generates route type definitions in `.next/types` so that `<Link href="...">`, `push()`, `replace()`, and `prefetch()` all get compile-time checking of route paths. A typo in a route string becomes a TypeScript error. Zero dependencies, one line of config.

2. **Zod validation** for dynamic route params and search params inside page components. This is runtime, not compile-time, but it catches malformed URLs from external sources that no static check can cover.

Together these cover ~90% of what TanStack Router's type safety provided without adding a routing library alongside Next.js's own.
