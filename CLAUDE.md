# CLAUDE.md

Claude Code instructions for this repository. The project guidance shared by all AI coding agents lives in `AGENTS.md`, imported here:

@AGENTS.md

## AI Skills

Three Claude Code Skills live at `.claude/skills/` and encode the team's check-in workflow. `/commit` and `/pr` are invocable by slash command **or** natural language ("commit this", "open a PR") — **this includes the case where _you_ offered to commit or open a PR and the human merely affirms ("yes", "go ahead", "do it"): that affirmation is the trigger.** (Only an affirmation of _your own commit/PR offer_ counts — a "yes" to an unrelated offer like a refactor, rename, or search is **not** a trigger; don't fire the Skill on it.) Route every commit/PR intent through the Skill via the `Skill` tool; never hand-roll the commit or PR with ad-hoc `git`/`gh`. On **every** natural-language (model-invoked) run, **announce `Using /commit` or `Using /pr` as you route — the first line of the message in which you call the `Skill` tool, before the call** — so the human can see which Skill fired (an ad-hoc commit can't honestly print it; announcing at the routing decision, not waiting until inside the Skill, is what makes it reliable). **When a Skill delegates (`/shipit` → `/pr` → `/commit`), the parent announces the handoff** (`Using /commit — delegated from /pr`); the delegated child does not re-announce. On the natural-language path the Skills also confirm intent first (Step 0) unless `.claude/skip-nl-confirm-commit-pr.local` exists (the confirmation offers a "don't ask again" option that creates that per-machine opt-out file); the announcement still fires even when that confirmation is skipped. `/shipit` is explicit-only (`disable-model-invocation: true`): on ship/merge intent, ask the human to type `/shipit` — never run or simulate the merge workflow yourself.

- `/commit [no-confirm] [issue-or-context]` — stage, run `npm test`, draft a Conventional Commit-style message, bundled human approval, push. See [.claude/skills/commit/SKILL.md](.claude/skills/commit/SKILL.md).
- `/pr [no-confirm] [PR#|URL|issue-or-context]` — fetch + rebase if main moved, push, open or update the PR. Does not watch CI. See [.claude/skills/pr/SKILL.md](.claude/skills/pr/SKILL.md).
- `/shipit [no-confirm] [PR#|URL|issue-or-context]` — orchestrates `/pr` (which orchestrates `/commit`), waits for CI green, merges via `gh pr merge --merge --delete-branch`, watches `main` for 5 minutes post-merge. Not `/ship`, which Claude Code reserves for its bundled skill that never merges. A checked-in merge gate asks a human before every `gh pr merge`; a machine can opt out for `/shipit` merges whose doubt checks pass (SKILL.md step 11). Never create the opt-out file `.claude/skip-merge-confirm.local` unless the human asks. A typed `no-confirm` as the first word of the argument on any of the three skips the commit-message and PR-draft approvals; only the human's typed argument turns it on, never wording or a model-passed argument. With the merge opt-out file, `/shipit no-confirm` merges to production unattended: nobody sees the commit or the PR before it merges unless a stop or doubt check fires. See [.claude/skills/shipit/SKILL.md](.claude/skills/shipit/SKILL.md).

Design and rationale: [docs/spec-portable-ai-procedures.md](docs/spec-portable-ai-procedures.md); natural-language-invocation design: [docs/plan-skill-nl-invocation.md](docs/plan-skill-nl-invocation.md).

A fourth skill, Anthropic's upstream `skill-creator` (used to build and eval the Skills above; model-invokable like `/commit` and `/pr` — only `/shipit` is explicit-only), is vendored verbatim at `.claude/skills/skill-creator/`, pinned to an upstream commit. Check/refresh via `node scripts/update-skill-creator.mjs --check`. See [docs/doc-skill-creator.md](docs/doc-skill-creator.md).

**Skill evals.** Skill-eval prompts (`.claude/skills/{commit,pr,shipit}/evals/evals.json`) are never executed against the real repo or real GitHub — any skill, any origin. Execution happens only inside a harness-built sandbox (`scripts/skill-evals/`, via `make-sandbox --fixture <name>`); see [docs/strategy-skill-evals.md](docs/strategy-skill-evals.md) for the safety model and the run workflow. New to skill evals? Start with the one-page [quick start](docs/strategy-skill-evals-quick-start.md).

## Claude Code specifics

- **File edits.** Use Edit and Write even in auto mode. Heredoc and `sed` edits break on this repo's backticks and `$`.
