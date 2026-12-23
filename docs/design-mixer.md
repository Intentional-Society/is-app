# Design — Mixer

Status: built — schema, history import, matching, derived numbers, admin API and admin pages. The sheet's history has not been imported yet (see Open decisions).

The mixer replaces the "IS Web Program Mixer Tracker" Google Sheet. Admins run a **round** for a program (Gumball Machine, Casework Pod, Presence Pod): pick who is in, get suggested groups with no repeats, adjust, commit, then record who actually met. It reproduces the sheet's behaviour, not its layout. Admin-only in v1.

## Vocabulary

- **Mixer program** — a program with a `mixer_settings` row. Each mixer is one lasting program; a quarter or month is a round inside it, not a new program.
- **Round** — one run of a mixer program for a period, named `<program name> · <period> <year>` (`Gumball Machine · Q4 2026`). At most one per program per period. Draft until committed.
- **Group** — 2–4 people who meet in a round.
- **Pairing** — one pair of people from a group. A group of 4 is 6 pairings.
- **Connection** — a pairing with `met = true`.

## The core rule

History is stored as pairings, and only connections count. Commit writes every pairing as met; an admin then marks no-shows as not met. A not-met pairing blocks nothing: the two people can be matched again.

Connections count across all mixer programs. Two people who met in Gumball Machine have met when Presence Pod is being matched, and a lookup lists every round they met in.

## Data model

All tables have RLS enabled with no policies, like the rest of the schema; admin access is enforced in the Hono admin router.

| Table                      | Holds                                                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `mixer_settings`           | One row per mixer program: `default_group_size` (2 for Gumball Machine, 4 for pods), `cadence` (`monthly`, `quarterly` or unset). |
| `mixer_people`             | Everyone who can be in a group: a member (`profile_id`) or a record-only person (`name`). Exactly one is set.                     |
| `mixer_rounds`             | `program_id`, `period`, `year`, `created_by`, `committed_at` (NULL while draft). Unique on program, period, year.                 |
| `mixer_round_participants` | Who is in for the round.                                                                                                          |
| `mixer_groups`             | `round_id`, `position`, `notes` (about the whole group).                                                                          |
| `mixer_group_members`      | Who is in each group.                                                                                                             |
| `mixer_pairings`           | `round_id`, `group_id`, `person_a_id < person_b_id`, `met` (default true), `notes` (about this pair only).                        |

Decisions:

- **Reuses `programs`.** Mixer programs are ordinary programs, so the roster is the program's active participants (`profile_programs`) and there is no second roster to maintain.
- **`mixer_people` exists for record-only people.** The sheet's history includes past participants who never had an app account (Pooja, Yuli). They keep their place in the history without a `profiles` row. A member gets a `mixer_people` row the first time they are added to a round.
- **`mixer_pairings` is the only history store.** Group views are derived from groups and pairings. A group note lives once on the group and is never copied onto its pairings.
- **Deleting a member deletes their mixer history** (`ON DELETE CASCADE` from `profiles`), consistent with permanent account deletion.
- **No Postgres enums.** `met` is a boolean and draft/committed is `committed_at`, following the schema's existing style.
- **The round name is derived**, not stored, so renaming a program renames its rounds.

## Importing the sheet's history

`scripts/import-mixer-history.ts` reads CSV exports of the sheet's **Program Pairs**, **Round Log** and (optionally) **Matches** tabs:

```
npx tsx scripts/import-mixer-history.ts --pairs pairs.csv --log log.csv --matches matches.csv
```

It is a dry run unless `--write` is passed. The dry run prints row counts, programmes it would create, names it could not match to a member, rows it could not place, and any member whose connection count differs from the sheet's "Times matched".

- Names match a member's display name, then a unique first name, case-insensitively. Known differences are in `ALIASES` and record-only people in `GUESTS`, both at the top of the script.
- Groups come from the Round Log, which carries the group notes. A round with no Round Log rows gets its groups from the pairings themselves.
- A round's `committed_at` is set from its period (start of the quarter or month, or the day), so imported rounds sort by when they happened.
- `--write` refuses to run while any name is unmatched, and refuses the transaction pooler (port 6543): the import is one multi-statement transaction (see `strategy-db-transactions.md`). Rounds already in the database are skipped, so it can be rerun.

The planning logic is pure and lives in `scripts/lib/mixer-import.ts`, tested by `tests/functional/server/mixer-import.test.ts`.

## Matching

`suggestRound(participants, groupSize, connections)` in `src/lib/mixer.ts` is a pure function ported from the sheet:

1. Order the participants by fewest connections, ties in random order, so each call can suggest a different round.
2. Start a group with the first person. Fill it with the first remaining person who has met no one already in the group.
3. When everyone left has met someone in the group, a repeat is unavoidable. The sheet took whoever was next (`firstInPool`). The default here is `oldestRepeat`: the person whose most recent meeting with the group is longest ago. Pass `pickRepeat: firstInPool` for the sheet's behaviour.
4. Nobody is left alone. A lone person joins the last pair to make a trio (25 people in pairs is 11 pairs and a trio). From a larger group, one member moves over instead (9 people in fours is 4, 3, 2).

It returns the groups and, per group, the pairs who have already met. The fill is greedy, so it can leave a repeat that a different order would have avoided; suggesting again reshuffles the ties.

## Derived numbers

Also pure, in `src/lib/mixer.ts`, over the list of connections that `listConnections()` (`src/server/mixer.ts`) loads:

- `timesMet` — connections per person. A group of four adds three to each member.
- `pairHistory` — how often two people met and in which rounds, most recent first.
- `freshPartners` — the participants a person has never met.
- `fairness` — per person: connections, last round, and a flag for never matched or below the roster's average.

## Admin API

All under `/api/admin/mixer`, behind `requireAdmin` like the rest of `/api/admin`. Logic is in `src/server/mixer.ts`. People in requests and responses are `mixer_people` ids, except where a member is chosen by `profileId`.

| Route                          | Does                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `GET /programs`                | Mixer programs with their settings and rounds.                                                         |
| `PUT /programs/:id`            | `{ defaultGroupSize, cadence }` — makes a program a mixer, or changes its settings.                    |
| `POST /rounds`                 | `{ programId, period, year }` — a draft round. 409 `round_exists` for a second one in the same period. |
| `GET /rounds/:id`              | The round with its participants, groups and pairings.                                                  |
| `DELETE /rounds/:id`           | Deletes a draft. A committed round is history: 409 `not_draft`.                                        |
| `PUT /rounds/:id/participants` | `{ profileIds, names }` — replaces the participants; returns `unmatched` and `ambiguous` names.        |
| `POST /rounds/:id/suggest`     | Suggested groups and their checks. Saves nothing.                                                      |
| `POST /rounds/:id/check`       | `{ groups }` — per group, the pairs who have met and where. Checks the body, saved or not.             |
| `PUT /rounds/:id/groups`       | `{ groups }` — replaces the draft's groups.                                                            |
| `POST /rounds/:id/commit`      | Commits: every pair in every group becomes a met pairing. 409 for no groups or a group of one.         |
| `PATCH /pairings/:id`          | `{ met, notes }` — record a no-show, or a note about the pair.                                         |
| `PATCH /groups/:id`            | `{ notes }` — a note about the whole group.                                                            |
| `GET /people`                  | Everyone who has been in a round, for the lookup pickers.                                              |
| `GET /people/:id/history`      | Everyone the person was paired with, most recent first, met or not.                                    |
| `GET /pairs/:a/:b`             | How often two people met, and in which rounds.                                                         |
| `GET /programs/:id/fairness`   | The program's active participants with connections, last round and fairness flag.                      |

Each write is one SQL statement, never a `db.transaction` (`strategy-db-transactions.md`). Replacing participants, replacing groups and committing are each a single statement with data-modifying CTEs that also re-check the round is still a draft, so a draft committed in between is not half-changed.

A member's `mixer_people` row is created the first time they are added to a round. Pasted names match member display names case-insensitively; a name no member has comes back as `unmatched`, a name several members share as `ambiguous`.

The e2e admin account gets a 404 on every mixer route: none is in `E2E_ADMIN_READS`.

## Admin pages

Under `/admin/mixer`, linked from the admin hub. Both pages 404 for non-admins, like the rest of `/admin`.

**`/admin/mixer`** has three tabs:

- **Rounds** — one box at the top adds a round (program, period, year) and can switch to "Add a mixer program", which turns an existing program into a mixer. The period starts on the one the program is due for: this month when its cadence is monthly (Gumball Machine), otherwise this quarter. Below it, each mixer program shows its group size, its cadence and its rounds (drafts marked).
- **Lookup** — the sheet's two questions: have these two met, and where; and for one person, who among a program's participants they have never met, plus everyone they were paired with.
- **Fairness** — a program's participants with connections, last round and status, sortable by column.

**`/admin/mixer/rounds/[id]`** is the round editor while the round is a draft, and the committed view after.

- **Participants** — the program's participants as checkboxes, each with their connection count and fairness flag (this replaces the sheet's fairness side panel). A new round starts with everyone selected. A paste box takes names one per line; names with no member, or more than one, are shown in red and left in the box to fix.
- **Groups** — Suggest, Add group, Clear, Save draft. To rearrange, select a person, then select another to swap them, or choose "Move here" on a group or on "Not in a group". Each group shows "All new" or its repeats and the rounds those pairs met in. The check reruns on every change, so there is no Check button.
- **Commit** — a two-step button that saves the groups and commits. It is disabled until every group has at least two people.
- **Committed view** — per group: its members, a group note, and each pair with a "met" checkbox and a pair note.

The group-editing moves are pure functions in `src/lib/mixer-draft.ts`.

Not covered by Playwright: `requireAdmin` gives the e2e admin a 404 on every mixer route, so the editor is tested with component tests (`tests/functional/client/mixer-round-editor.test.tsx`) and the API with functional tests.

## Open decisions

Parked for later; none blocks the admin pages.

- **Suggest could try many times and keep the best.** One greedy pass can leave a repeat another order avoids. On the sheet's Q4 2026 Gumball list, 200 suggestions gave 1 to 3 repeats each (1.8 on average). Running many passes per click and keeping the fewest repeats is a small change.
- **Sheet names have not been matched to real accounts.** The import's name matching has only run against test data. Before `--write`, run the dry run against the live member list and settle every unmatched or ambiguous name (eighteen sheet names are first names only).
- **A leftover person in groups of four.** The sheet's written rule and its example disagree. Built: a lone person joins a pair to make a trio, and from a larger group one member moves over (nine people in fours is 4, 3, 2). Confirm that is what admins want.
- **Drag and drop in the round editor.** Planned as click-to-move in v1, to avoid a new dependency.
- **"Out" and "sitting out".** A participant row means "in"; the sheet's other two states were dropped because no rule uses them.
- **Record-only people in new rounds.** Pooja and Yuli exist only in imported history; nothing adds a record-only person to a new round.
- **Re-pairing people who could not meet.** Gumball Machine tells members that someone who missed a round may be paired with another person who missed one. Not-met pairings are recorded, but Suggest does not use them.
- **`mixer_pairings(met)` index.** The brief asked for one; it was left out as a two-value column gains little from an index at this size.

Out of scope for now: participant notifications, member self-service, attendance confirmation feeding the relationship web, a recency threshold for repeats, and interest-based matching.
