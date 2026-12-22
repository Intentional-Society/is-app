# Security Strategy

# HTTP Headers

This doc explains the security headers we serve from `next.config.ts` — what each one does, why it's set the way it is, and what would make us reconsider. Headers are applied to every route via Next's `headers()` config; they are part of the production response and we accept that they also constrain `next dev`.

## Threat model in one paragraph

Intentional Society is an authenticated app for a small membership network. The realistic risks are: (1) XSS via dependency compromise or a careless `dangerouslySetInnerHTML`, (2) clickjacking of authenticated users, (3) accidental data leakage through the `Referer` header to third parties, and (4) network-level downgrades. The headers below address those four directly. We are not trying to defend against a sophisticated targeted attacker — if our supply chain is compromised end-to-end, headers won't save us.

## `X-Frame-Options: DENY`

Prevents any site from loading our app in an `<iframe>`. This blocks classic clickjacking against authenticated members.

`Content-Security-Policy: frame-ancestors 'none'` (below) is the modern equivalent and supersedes XFO in any browser that supports CSP. We keep both as belt-and-suspenders for ancient browsers and well-meaning intermediaries that strip CSP. There is no downside — they agree.

Reconsider if we ever need to embed the app inside a partner site or an internal admin shell.

## `X-Content-Type-Options: nosniff`

Tells browsers to trust the `Content-Type` we send and not guess. The classic exploit is uploading a file labeled `image/png` that is actually HTML/JS, then tricking the browser into rendering it as a document. Cheap, no downside. Always on.

## `Referrer-Policy: strict-origin-when-cross-origin`

When a member clicks a link to a third party, only the origin (`https://app.intentionalsociety.org`) is sent — never the path or query string. Same-origin navigations still get the full URL (needed for analytics, logging, and back-button heuristics). HTTP downgrades send no referrer at all.

The stricter alternative (`no-referrer` or `same-origin`) breaks legitimate things — partner sites use referrer for attribution, and OAuth flows sometimes rely on it. `strict-origin-when-cross-origin` is the modern browser default; we set it explicitly so it survives proxies that strip defaults.

## `Permissions-Policy: camera=(), microphone=(), geolocation=()`

Disables three powerful browser APIs we don't use. Even though our own code doesn't call `getUserMedia`, this stops a compromised dependency or an embedded `<iframe>` from prompting a member for camera access on our origin.

We could disable more (`payment`, `usb`, `interest-cohort`, `screen-wake-lock`, etc.) for defense-in-depth. We've kept the list short because each entry is a future-self trap: the day someone wants to add a "scan QR code to join an event" feature, the camera will silently fail to initialize and the failure mode is non-obvious. Add capabilities to this list when we know we're not going to use them; resist the urge to disable everything pre-emptively.

## `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`

Tells browsers to refuse HTTP for `app.intentionalsociety.org` and every subdomain for two years. After the first successful HTTPS visit, the browser will not let the user click through a cert error or accept a downgrade.

Three flags, three considerations:

- **`max-age=63072000`** (two years) is the value the HSTS preload list requires. Anything shorter is fine but won't qualify for preload.
- **`includeSubDomains`** extends the policy to every `*.intentionalsociety.org`. This is what we want — a forgotten `staging.intentionalsociety.org` running plain HTTP would otherwise be a phishing vector — but it is a commitment. Any future subdomain must serve valid HTTPS or it becomes unreachable to anyone who has visited the app.
- **`preload`** is the load-bearing one. The directive itself does nothing until we actually submit `intentionalsociety.org` to [hstspreload.org](https://hstspreload.org). Once submitted and accepted, the policy is baked into Chrome/Firefox/Safari and cannot be quickly removed — rollback takes months. **We have not submitted yet.** The directive is in the header to signal intent and to make sure the long `max-age` and `includeSubDomains` are correct before we commit.

Reconsider `preload` only after we've inventoried every subdomain and confirmed each one terminates TLS correctly.

## Content-Security-Policy

CSP is the only header here that meaningfully constrains XSS. The directives below are fallback-aware: anything not explicitly listed inherits from `default-src 'self'`.

### `default-src 'self'`

The catch-all. Anything we don't override is restricted to the same origin.

### `script-src 'self' 'unsafe-inline'`

Same origin plus inline `<script>` tags.

`'unsafe-inline'` is the weakest link in this CSP. It exists because Next's App Router emits inline hydration scripts (`__NEXT_DATA__`, route announcer, the flight payload), and Next does not currently emit them with a stable nonce or hash. With `'unsafe-inline'` present, CSP cannot block an injected `<script>injected()</script>` — so this header is mostly defense against external script loads, not against XSS in our own HTML.

The fix is a nonce-based CSP applied via Next middleware: generate a per-request nonce, attach it to every framework script via `headers()` plumbing, and replace `'unsafe-inline'` with `'nonce-...' 'strict-dynamic'`. This is a meaningful change (middleware runs on every request, has cold-start cost, and needs careful testing of the streamed HTML) so it is tracked separately as a follow-up.

`'unsafe-eval'` is added to `script-src` **only when `NODE_ENV !== "production"`**, because React Refresh (HMR) under `next dev` uses `eval`/`new Function` to apply hot updates. Production Next 15 has no such requirement, so the production CSP is strictly stronger than the dev CSP. The branch is a single ternary in `next.config.ts` keyed on `process.env.NODE_ENV`, evaluated at build time.

The asymmetry means dev cannot catch a CSP regression that only fires in production. The mitigation is the rule in the "Updating these headers" section below: verify CSP changes in a deployed preview, not just locally.

### `style-src 'self' 'unsafe-inline'`

Same shape as `script-src`. `'unsafe-inline'` is required because Tailwind v4, Next's font loader, and several Radix-derived components inject inline `style` attributes for layout calculations. The XSS risk from inline styles is much lower than from inline scripts (no JS execution, limited to CSS-injection tricks), so we accept this without a follow-up.

### `connect-src` (env-conditional)

Outbound XHR/fetch/WebSocket destinations.

- **Production:** `connect-src 'self' https://*.supabase.co`
- **Dev:** `connect-src 'self' https://*.supabase.co http://127.0.0.1:54321`

The two entries:

- **`'self'`** covers our Hono API routes (all database access), the Sentry tunnel at `/error-handling` (configured via `tunnelRoute` in `next.config.ts`), and the next-axiom client proxy at `/_axiom/*`. Both observability tools route browser telemetry through our own origin, which is why this list is short.
- **`https://*.supabase.co`** is required because Supabase Auth (GoTrue) is the only Supabase service we call directly from the browser. The signin/signup forms call `supabase.auth.signInWith*` and `updateUser`; the `AuthProvider` subscribes to `onAuthStateChange`, which performs background token refreshes against `https://<project>.supabase.co/auth/v1/token`. Database queries do **not** go to Supabase from the browser — they go through Hono.

The dev-only `http://127.0.0.1:54321` entry exists because `npm run dev` points the browser auth client at the local Supabase stack (`NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`). Without it in dev, every signin/signup/token-refresh call would be CSP-blocked. The branch is keyed on `process.env.NODE_ENV` so the URL never appears in production response headers.

Notably absent in production:

- **`wss://*.supabase.co`** — we don't use Supabase Realtime (no `.channel()` / `.subscribe()` anywhere in `src/`), and the JS client only opens a WebSocket when Realtime is explicitly invoked. Add it back if/when we adopt Realtime.
- **`https://o*.ingest.sentry.io`, `https://js.sentry-cdn.com`** — unnecessary because of the Sentry tunnel.
- **`https://*.axiom.co`** — unnecessary because next-axiom proxies through `/_axiom/*`.

If we ever route auth through our own backend (server-side endpoints that proxy GoTrue), `https://*.supabase.co` can also be removed and `connect-src` collapses to `'self'` — but there are no concrete plans to do this.

### `img-src 'self' data: blob: https:`

Same origin, plus `data:` URIs (used by inlined SVGs and small icons), `blob:` URLs (used by client-side image previews), and any HTTPS host. The wildcard is permissive — an attacker who controls page HTML could exfiltrate a small amount of data via image URLs — but member avatars and OAuth profile pictures come from many origins (Supabase storage, Google, GitHub, etc.), and enumerating them is high-maintenance.

Reconsider narrowing if we move to a single avatar host or if a CSP report ever shows an unexpected image source.

### `font-src 'self'`

Fonts only from our own origin. We use `next/font/google` (Gudea, Ovo) which downloads the font files at build time and serves them from `_next/static/...`, so `'self'` is sufficient. There is no need to allow `fonts.gstatic.com`.

### `worker-src 'self' blob:`

Workers can be loaded from our own origin, plus `blob:` URLs constructed in JS. We don't instantiate workers in our own code, but `blob:` is allowed so that Sentry session replay (which spawns its replay worker from a `Blob`) will work the moment we enable it, without a separate CSP change racing the feature flag.

The cost of allowing `blob:` is that an attacker who already has script execution can spawn a worker from a `Blob` they constructed — but at that point the attacker already has script execution, so the worker doesn't meaningfully widen the blast radius. Cross-origin worker URLs are still blocked.

### `object-src 'none'`

Blocks `<object>`, `<embed>`, and `<applet>` entirely — there is no legitimate plugin content in this app, and these elements are a classic XSS escape hatch. CSP would already fall back to `default-src 'self'`, but `'none'` is stricter and clearer about intent.

### `base-uri 'self'`

Restricts what `<base href="...">` can point to. Without this directive, an attacker who lands a single injected tag (e.g., via a stored XSS in a name field) can rewrite every relative URL on the page to point to their server, exfiltrating subsequent navigations and form posts. With `'self'`, the injected `<base>` is ignored.

### `form-action 'self'`

Forms can only submit to our own origin. All forms in the app are either `onSubmit`-driven (signin, signup, welcome) or POST to a same-origin route handler (`<form action="/signout" method="post">` in the site header); both stay same-origin, so this is purely defensive against future changes that introduce cross-origin form posts.

### `frame-ancestors 'none'`

Nobody can embed us in an iframe. This is the modern replacement for `X-Frame-Options: DENY` — both are set; whichever the browser supports wins.

### `upgrade-insecure-requests`

Tells the browser to silently rewrite any `http://` subresource to `https://` before fetching. This is a safety net: if a future commit hardcodes `http://example.com/img.png`, the browser will fetch the HTTPS variant rather than triggering a mixed-content failure or — worse — succeeding over plain HTTP. Cheap belt-and-suspenders that pairs with HSTS.

## What we don't set (and why)

- **`Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy` / `Cross-Origin-Resource-Policy`** — These enable browser process isolation (Spectre mitigation, `SharedArrayBuffer`). We don't need `SharedArrayBuffer`, and turning these on can break OAuth popups and third-party embeds. Skipped intentionally.
- **CSP report endpoint** — `report-to` / `report-uri` would let us see what the policy is blocking in the wild. Worth wiring up if we get a real CSP regression; not worth the noise floor today.

## Updating these headers

Three rules:

1. **Add to `connect-src` only when a real request is being blocked.** Don't pre-emptively whitelist a service we might integrate with.
2. **Verify in the browser, not just in tests.** CSP violations appear in the DevTools console; functional and e2e tests almost never catch them because Playwright runs against a permissive headless Chromium. Open the deployed site, look for `Refused to ...` errors, fix them.
3. **Loosening is a one-way ratchet.** Anything added here is harder to remove than to add — every addition needs a one-line justification in the comment next to it, like the existing `connect-src` comment.

# Supply-chain quarantine

`.npmrc` sets `min-release-age=3`, so `npm install` ignores any package version published in the last three days. The window is long enough to catch the usual post-publish takedown cycle (Shai-Hulud, debug/chalk, etc.) and short enough to not block routine upgrades. Override with `--min-release-age=0` on the command line for a genuine emergency install.

Requires npm ≥11 — older npm warns and ignores the setting, so this is silent if the Vercel build image ever rolls back. The gate engages on dependency resolution (adding or bumping a dep); `npm ci` against a frozen lockfile installs whatever's pinned regardless.

Dependabot has no visibility into `.npmrc`, so `.github/dependabot.yml` carries a matching `cooldown.default-days: 3` for the npm ecosystem. Keep the two values in sync — otherwise Dependabot opens PRs bumping to versions the `.npmrc` quarantine would still reject.

## Dependency install scripts

`allowScripts` in `package.json` denies every dependency install script in the tree: `lefthook`, `esbuild`, `@sentry/cli` and `fsevents`. None of them needs its script. `esbuild` and `@sentry/cli` get their binaries from per-platform optional dependencies, and `npm run setup` runs `lefthook install` itself, so a fresh clone gets its git hooks from setup, never from `npm install`. `fsevents` is a macOS-only optional dependency that ships its prebuilt `fsevents.node`; npm counts its `binding.gyp` as an install script, so only macOS installs hit the check (Linux CI and Vercel never install it). npm 11.19 already honors explicit `false` entries.

`.npmrc` sets `strict-allow-scripts=true`, so a dependency with install scripts that `allowScripts` doesn't list fails the install (`ESTRICTALLOWSCRIPTS`) — locally, in CI and on Vercel. Without it, npm 11 warns and runs the script, and npm 12 skips it with a warning. This is the case that matters: a compromised release that adds a `postinstall` to a package that never had one, or a new transitive dependency that arrives with one. Expect it as red CI on the Dependabot PR that introduced the script.

When an install fails with `ESTRICTALLOWSCRIPTS`, decide whether the package needs them and record the answer with `npm install-scripts deny <pkg>` or `npm install-scripts approve <pkg>`. Deny and name-only entries survive version bumps; `approve` pins `pkg@version` unless given `--no-allow-scripts-pin`. On npm 11.19.1, `--dry-run` on these subcommands still writes `package.json`.

# Dependency scanning

Three GitHub features and one workflow act on dependency advisories, configured independently. Confusing them is the main hazard.

**Dependabot alerts** are on, and are the source of truth for what's outstanding.

**Dependabot version updates** are configured in `.github/dependabot.yml`: weekly, with patch and minor bumps batched into one `minor-and-patch` group PR. For npm they bump only direct dependencies (Dependabot doesn't support `dependency-type: indirect` for npm), so a transitive fix lands only when a direct bump re-resolves it. The weekly `npm audit fix` PR clears the rest.

**The weekly `npm audit fix` PR** (`.github/workflows/npm-audit-fix.yml`) runs plain `npm audit fix --package-lock-only --ignore-scripts` on Tuesdays, after Dependabot's Monday run, and keeps one lockfile-only PR open on `chore/npm-audit-fix`. The PR opens only when the run clears at least one advisory, and lists the ones it clears: `npm audit fix` also bumps every package flagged through a vulnerable dependency to its newest in-range version, which can churn much of the lockfile while clearing nothing. npm resolves through `.npmrc`, so the quarantine above still applies. Review the PR's version table for downgrades: npm can move a deduped package down within its range.

**Dependabot security updates** — the repo-level toggle at `PUT /repos/{owner}/{repo}/automated-security-fixes` — are deliberately **off**. With the toggle on, Dependabot opens a pull request per alert with an available patch, up to 10 open at once regardless of `open-pull-requests-limit`. Grouping them (`groups` with `applies-to: security-updates`) would collapse those into one PR, but `cooldown` doesn't apply to security updates, so they'd skip the three-day quarantine; `npm audit fix` honors it.

## The critical-alert fast lane

A repository auto-triage rule named **Critical alert fast lane** gives us a bypass for genuinely urgent advisories without the flood. As built on 2026-09-03:

| Setting       | Value                                     |
| ------------- | ----------------------------------------- |
| Target alerts | `severity:critical` `scope:runtime`       |
| Action        | Open a pull request to resolve this alert |
| State         | Enabled                                   |

The mechanism is the rule, not the toggle. **The "open pull requests" action is available only while Dependabot security updates are off**, and dismissal rules do _not_ suppress pull requests while they are on — the two are alternative PR sources, not layers. GitHub's docs put it plainly: "for an 'open a pull request' rule to take effect, you must ensure that Dependabot security updates are **disabled**." Turning the toggle back on silently supersedes this rule. Related ordering nuance: dismissal rules always act before rules that open pull requests.

Rules live at Settings → Advanced Security → Dependabot rules → New rule (limit 10 per repository during the public preview). They are **UI-only** — no YAML, and no documented REST or GraphQL API for repository-level rules; the public GraphQL schema exposes no auto-triage types at all. So unlike `dependabot.yml`, this configuration is not in the repo, not reviewable in a pull request, and not reproducible from a clone. The table above is the only record — keep it current if the rule changes.

This repo is public, so GitHub's preset "Dismiss low impact issues for development-scoped dependencies" is on by default. It is narrowly curated and does little for us.

## Reading `npm audit`

`npm audit` reports the entire subtree of anything in `dependencies` as production, which overstates exposure. `@sentry/nextjs` must sit in `dependencies` for its runtime SDK, so its build-time half — `@sentry/webpack-plugin`, `@sentry/bundler-plugin-core`, `webpack` and their transitive deps — is labelled production too. That code is reached only through `build/*/config/**`, the `withSentryConfig` path that runs on the Vercel build machine, and `config/webpack.js` loads the bundler plugin lazily, so none of it enters the deployed function bundle. Confirm the path with `npm ls <package> --omit=dev` before treating a "production" advisory as request-reachable.

**Never run `npm audit fix --force` here.** As of 2026-09-03 npm's offered fix for the remaining `esbuild` advisories is `drizzle-kit@0.18.1` — a downgrade from 0.31.10 that would gut the migration toolchain. Those advisories are dev-scope and stay until drizzle-kit drops its deprecated `@esbuild-kit/*` dependencies upstream. Plain `npm audit fix` is safe and lockfile-only.

# Secret rotation

If a secret is suspected compromised, rotate it immediately using the steps below.

## `CI_RESET_TOKEN`

**Impact if leaked:** An attacker can POST to `/api/_test/reset` and wipe profile fields + invites for the two e2e test accounts, or put them in the onboarded state.

**To rotate:**

1. Generate a new random string (e.g. `openssl rand -hex 32`)
2. Update the `CI_RESET_TOKEN` secret in GitHub Actions (Settings → Secrets → Actions)
3. Update the `CI_RESET_TOKEN` env var in Vercel for Preview and Development environments
4. Optionally update `CI_RESET_TOKEN` in `.env.local.example` (the value there is arbitrary — any string works locally)

## `E2E_REGULAR_PASSWORD` / `E2E_ADMIN_PASSWORD`

**Impact if leaked:** An attacker can sign in as one of two fake e2e accounts (`e2e-regular@testfake.local` / `e2e-admin@testfake.local`). Either one sees what any member sees. `e2e-admin` is a prod admin whose admin access is capped to the reads in `E2E_ADMIN_READS` (`src/server/auth-middleware.ts`): app settings, pending relation hints, hidden members, and the program list.

**To rotate:**

1. Change the password in the Supabase dashboard → Authentication → Users (production project)
2. Update the corresponding secret in GitHub Actions (Settings → Secrets → Actions)
3. Update `.env.local.example` if the local default changed (though local values are arbitrary)

**Keeping them out of the e2e report:** `e2e.yml` uploads the Playwright HTML report as an artifact, and artifacts of a public repo can be downloaded by any signed-in GitHub user. Playwright titles a fill step `Fill "<value>"` and a trace records every call's arguments and request bodies, so a password typed with `locator.fill` or under tracing ends up in that artifact. The suite therefore types passwords only through `signInThroughForm` (`tests/e2e/helpers/session.ts`), which sets the field from inside the page, and only in the setup project, which runs with `trace: "off"`. CI records no traces at all (`playwright.config.ts` turns them off when `CI` is set): a trace also holds DOM snapshots and response bodies, and the specs load member pages on a preview that shares prod data. The teardown project signs every account out at the end of the run, so the sessions the run created don't outlive it.

## `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY`

**Impact if leaked:** Valid for `auth/v1` endpoints only — it cannot reach application data because the Supabase Data API is disabled. An attacker could request sign-in links for existing members' addresses, but cannot create an account (Supabase signups are off, see `docs/doc-supabase.md`) or read or write member data.

**To rotate:** Generate a new key in the Supabase dashboard → Project Settings → API → Reset publishable key. Update Vercel env vars and re-deploy.

## `SENTRY_AUTH_TOKEN`

**Impact if leaked:** Attacker can upload source maps to or delete releases in the Sentry project. No member data is accessible.

**To rotate:** Revoke the token in Sentry → Settings → Auth Tokens. Generate a new one and update the Vercel env var.

# Agent merge guardrail

A checked-in Claude Code PreToolUse hook (`.claude/hooks/ship-merge-gate.mjs`, registered in `.claude/settings.json` for the Bash and PowerShell tools) asks a human to approve any `gh pr merge` an agent attempts. Its `if` rules run it only for a command with a `gh pr merge` or `…gh.exe… pr merge` subcommand, which Claude Code matches per subcommand, so a command that only mentions `gh pr merge` (a `grep` for it) doesn't prompt; a mention that names `gh.exe` does. Merges run through another shell (`bash -c "…"`, `sh -c`, `env X=1 …`) don't match and fall to the session's permission mode. The prompt holds in every permission mode, `bypassPermissions` included, and over a local `allow` rule. The hook is registered with `onFailure: "block"`, so a crash or a missing script blocks the command instead of letting it run. Checked-in `ask` rules also catch any merge with `--admin`, `--auto`, another repository (`-R`, `--repo`), or a flag between `gh` and `pr` (`gh --repo x pr merge`).

One exception: on a machine with the gitignored `.claude/skip-merge-confirm.local`, the hook stays silent when the last message the human typed is `/shipit` and the merge command's description starts with "Looks safe to me" (which `/shipit` writes only when its doubt checks pass). The merge then runs under `/shipit`'s own `allowed-tools` grant, which Claude Code applies only during that typed turn and only to `gh pr merge <N> --merge --delete-branch`; Claude Code checks each part of a compound command itself. The hook never grants anything, so a mistake in it can only add or miss a prompt. A local `disableAllHooks` setting also turns the gate off.

It is a tripwire on the normal `gh pr merge` path, not a hermetic seal (a raw `gh api …/merge` call isn't matched); GitHub branch protection is the hard backstop. See [plan-skill-nl-invocation.md](plan-skill-nl-invocation.md).
