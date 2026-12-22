# Design — Return to the requested page after sign-in

Status: design only, not built. 2026-12-21. Authors: James and Claude.

A signed-out member who opens a link such as `/programs/abc` is sent to `/signin`, and after signing in lands on the home page. This feature takes them to the page they asked for.

## Flow

1. **Remember.** The proxy (`src/lib/supabase/middleware.ts`) puts the requested path and query in a request header, dropping any inbound value first as it does for the user header. `requireUser()` reads it and redirects to `/signin?next=<path>`.
2. **Carry.** Each way of signing in passes `next` along, URL-encoded, and ends at `/?next=<path>`:
   - password: the form navigates there
   - already signed in: `/signin` redirects there
   - email link: `next` is a parameter of `emailRedirectTo`; the callback's transit form carries it as a hidden, HTML-escaped field, and the `POST` redirects there
3. **Resolve.** The home page is the only place that acts on `next`. For a signed-in member it runs the welcome check first, then validates `next` and redirects, or shows the home page.

One resolver means one place to validate, and the steps before it only ever redirect to `/`. It costs one extra redirect.

## Which destinations are allowed

`next` is attacker-controlled: anyone can send a link to `/signin?next=…`. An unchecked value would let a real sign-in here end on a look-alike site.

A destination must be in an allowed section of the app: `/admin`, `/intentions`, `/invites`, `/iv`, `/me`, `/members`, `/myweb`, `/programs`, `/wishes`. Anything else shows the home page.

- Parse first, then check the result. `new URL()` resolves dot segments and backslashes, so `/.//evil.com` becomes `//evil.com`; a check on the raw string misses it.
- The parsed origin must be ours.
- The first path segment must equal an allowed section, so `/iv/funds/abc` passes and `/ivory` does not.
- Redirect to the parsed path and query, never the raw value.

The list covers sections rather than exact pages, so a new page inside a section needs no change; a new section sends people home until it is added. `/api`, `/auth`, `/signin`, `/signout` and `/welcome` stay off it. Permission checks remain each page's own job.

## Welcome flow

Only the home page sends a member into the welcome steps. Resolving `next` after that check keeps a new or imported member from skipping them. The destination is dropped in that case; carrying it through the welcome steps is out of scope.

## Out of scope

- Sign-up and password-reset links, which keep ending where they do today.
- URL fragments (`#…`), which browsers don't send to the server.
- Destinations on other sites.

## Tests

- Validator: each allowed section, `/ivory`, `/api/me`, absolute and protocol-relative URLs, backslashes, control characters, `/.//evil.com`, `/x/..//evil.com`, `/%2e//evil.com`.
- Callback: `next` survives the transit form, escaped.
- End to end: a signed-out deep link returns to the page after sign-in; a member with an unfinished welcome step gets that step.

## Docs to update when built

The `emailRedirectTo` tables in `docs/doc-supabase.md` and `docs/design-emails.md`, and the page-gate note in `src/lib/api-server.ts`.
