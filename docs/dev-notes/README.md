# Developer notes

A shared, version-controlled place for the working notes developers want to keep and pass on: machine setup, how-tos, things learned the hard way, and handoffs between people or sessions.

Everything here is a note, not policy. Rules and decisions belong in `AGENTS.md`, the `strategy-*` and `design-*` docs, and `docs/devjournal.md`. When a note turns into something the whole team should follow, move it to one of those and leave a link behind.

## Layout

- `docs/dev-notes/<github-handle>/` — one folder per developer, named by GitHub handle (for example `docs/dev-notes/DarrellDuane/`). Anything goes; others may read but shouldn't edit without asking.
- `docs/dev-notes/shared/` — notes meant for everyone (a how-to, a gotcha, a setup recipe). Anyone may add or improve these.

Name files in kebab-case with a `.md` extension. Start each note with a one-line summary and a date (`2026-12-12`), so readers can tell how fresh it is.

## What not to put here

- Secrets of any kind: passwords, API keys, tokens, `.env` contents, private keys. Name where a secret lives; never quote it.
- Personal details about other people, or server addresses and hostnames that aren't already public.
- Throwaway scratch files. Keep those out of git.

Changes under `docs/` are docs-only: they skip `npm test` and the Vercel build (`scripts/docs-only.mjs`). Biome still lints and formats them, so run `npm run lint` before committing.
