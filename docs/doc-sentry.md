# Sentry Configuration

## Account

- **Org:** intentionalsociety
- **Project:** is-app-sentry
- **Dashboard:** https://intentionalsociety.sentry.io

## Environment Variables

| Variable                 | Where                    | Purpose                          |
| ------------------------ | ------------------------ | -------------------------------- |
| `NEXT_PUBLIC_SENTRY_DSN` | Vercel (Production only) | Client-side error reporting      |
| `SENTRY_DSN`             | Vercel (Production only) | Server-side error reporting      |
| `SENTRY_ORG`             | `.env.local`, Vercel     | Source map upload (org slug)     |
| `SENTRY_PROJECT`         | `.env.local`, Vercel     | Source map upload (project slug) |
| `SENTRY_AUTH_TOKEN`      | `.env.local`, Vercel     | Source map upload (auth token)   |

Auth tokens are generated at Settings → Auth Tokens in the Sentry dashboard.

## SDK Version

`@sentry/nextjs` stays on 10.x; `.github/dependabot.yml` ignores the 11.x line. v11 makes data collection opt-out (cookies, request bodies, user info and DB query data are collected unless `dataCollection` says otherwise) and requires Safari 15, above our Safari 13.1 hard floor (`docs/strategy-browser-support.md`). Sentry has backported fixes to each previous major for about 14 months after its successor shipped (11.0.0 shipped 2026-09-23).

## Monitors

- **Uptime:** `GET https://app.intentionalsociety.org/` every 5 minutes, passing on any 2xx; an issue opens after 2 consecutive failures (~10 minutes of downtime) and resolves after 1 success. The Developer plan includes one uptime monitor.
- **Alerting:** the project-wide "Send a notification for high priority issues" rule emails suggested assignees (else recently active members), covering error and uptime issues in every environment, `e2e` included.

## How It Works

- **Client errors:** `instrumentation-client.ts` initializes Sentry in the browser with error tracking, performance traces, and opt-in session replay (see below)
- **Server errors:** `sentry.server.config.ts` loaded via `src/instrumentation.ts` at server startup; it must stay in `src/` (see `tests/functional/server/instrumentation-location.test.ts`)
- **Server event delivery:** a server capture only queues the event, and Vercel can freeze the function before it is sent. The SDK flushes only in route handlers it wraps, and Turbopack builds wrap none, so we call `flushSentry()` (`src/lib/sentry-flush.ts`): the API middleware on every request, and the auth callback and About page metrics directly. `api.onError` reports thrown API errors, which Hono's default handler would answer itself.
- **Server health check:** as an admin, open `/api/admin/sentry-check` to see whether the server SDK initialized, whether it is enabled, its DSN host, and the runtime `VERCEL_ENV`. Add `?send=1` to send a test event and report whether its flush succeeded.
- **React crashes:** `src/app/global-error.tsx` catches uncaught errors and reports to Sentry
- **Source maps:** uploaded automatically during `next build` when `SENTRY_AUTH_TOKEN` is set
- **Tunnel route:** `/error-handling` proxies all browser-side Sentry traffic (errors, traces, replay) through our domain to avoid ad blockers
- **Production deploys only:** both init configs set `enabled` on `VERCEL_ENV === "production"` (inlined into the client bundle via the `env` key in `next.config.ts`). Preview deploys and local dev send nothing — preview e2e runs were generating thousands of tunnel POSTs per run, tripping Vercel traffic-spike alerts
- **E2E environment:** the post-deploy e2e suite runs headless Chromium against production. `src/lib/sentry-environment.ts` reports anything with a `HeadlessChrome` user agent under the `e2e` environment, so `vercel-production` holds member data only. The client sets it at init (errors, traces, sessions, replays); the server sets it per error event in `beforeSend`, since its environment is per process. Server traces from e2e requests still report as `vercel-production`

## PII Handling

`sendDefaultPii` is **off** on both client and server. With it enabled, Sentry's Next.js SDK auto-attaches request cookies, the `Authorization` header, and the user's IP to every event — all of which expose session tokens for an authenticated app.

The SDK still attaches request headers, so two scrubbers in `src/lib/sentry-scrub.ts` run on every event. Sentry calls `beforeSend` for errors only, so each is also set as `beforeSendTransaction`:

- **Client** (`scrubClientEvent`): on `/auth/`, `/signin`, and `/signup` URLs, the query string is dropped from `event.request.url` so OAuth tokens like `?code=...` don't ship. The event itself is still sent so genuine errors on these routes remain visible.
- **Server** (`scrubServerEvent`): the same, plus cookies and the headers that carry a session, a secret or the member (`PRIVATE_HEADERS`).

Unit tests for both scrubbers live in `tests/functional/server/sentry-scrub.test.ts`.

## Session Replay — opt-in only

Replay records nothing by default. To see what a user is experiencing in a "works on my machine" scenario, have them load any page with `?debug-replay=1` — that browser session then records at 100% (including buffered capture of any errors) and appears under Replays in the Sentry dashboard. The flag persists in `sessionStorage`, so it survives navigation within the app and clears when the tab closes.

Recordings are masked: `maskAllText: true` and `blockAllMedia: true` mean only structural placeholders for text and no images/video.

## Sample Rates

Sentry reports from production deploys only (the `enabled` gate), so a single set of rates applies:

| Setting         | Rate                             |
| --------------- | -------------------------------- |
| Traces          | 10%                              |
| Session replay  | 0% (100% with `?debug-replay=1`) |
| Replay on error | 0% (100% with `?debug-replay=1`) |

Adjust in `instrumentation-client.ts` and `sentry.server.config.ts`.
