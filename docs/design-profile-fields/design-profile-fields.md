# Design — Program profile fields

Status: draft for approval. Last updated 2026-12-18.

## Intent

A program needs to know things about its participants that the IS Web profile doesn't hold: an IV participant's venture stage or investment thesis, another program's dietary needs or availability. Today each such question would be a code change.

Program profile fields let a program's leaders, or a site admin, define their own profile questions for that program. Participants answer them on their IS Web profile, and each field says who may view, edit and clear its answers. Intentional Ventures (IV) is the first program to use it; nothing in it is IV-specific.

Answers must be queryable with plain SQL ("which IV participants are at seed stage?" is a join), so every answer is a typed row, never JSON.

## Depends on the roles module

Roles and access control are a separate module, specified by James, because arts projects and fund management will need the same building blocks. That module owns program roles (the leader role), who can manage a program, the audiences, the View / Edit / Delete grid and its storage, the active-account rule, closed programs, and retiring IV's `iv_role`.

This spec owns what is specific to profile fields: field types, the answer tables, the field lifecycle, the pages and the answer UI. Sections that start with **Requirement for the roles module** state what profile fields needs from that module, as input to its spec, not as this spec's design. Where the roles module decides differently, it wins and this spec is updated to match. Profile fields can't ship before the parts of the roles module it uses.

## Goals

- Leaders and site admins define profile fields for a program: text, long text, single choice, multi choice.
- Participants answer them from their own profile.
- Every field carries its own permission grid: **View / Edit / Delete** × **Admin / Program Leaders / Program Members / Everyone / User** (15 checkboxes).
- Programs can have any number of leaders.
- A closed program's fields stay invisible outside it: a member who can't view a field never learns it exists.
- Answers live in normalized tables and can be queried and joined in SQL.

## Non-goals

- A general survey or form builder (one-off forms, repeated submissions, anonymous responses). These are profile fields: one current answer per person per field.
- A drag-and-drop canvas, conditional logic, field validation beyond type and required, or field types other than the four above.
- Fields shown to signed-out visitors. The app is behind sign-in.
- Changing `iv_profile_extensions` beyond retiring `iv_role` (see Decisions).

## Anti-goals

These would make it a failure even if it works:

- Answers stored as JSON or JSONB.
- A leader able to read or change another program's fields or answers, or reach any `/admin` tool.
- A permission rule that only the UI enforces. Every API read and write checks it on the server.

## Roles

> **Requirement for the roles module.** Profile fields needs at least these two levels, kept distinct:

| Role           | Stored as                                | Scope                               | Set by                                                                               |
| -------------- | ---------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------ |
| Site admin     | `profiles.is_admin` (existing)           | Whole app                           | Site admins (existing)                                                               |
| Program leader | `profile_programs.role = 'leader'` (new) | One program; any number per program | Site admins, or that program's leaders, on its manage page or `/admin/programs/[id]` |

A leader is also a participant: the role lives on their `profile_programs` row. Leaving the program (`left_at` set) ends both: the leave path resets `role` to `participant`, so rejoining through self-serve Join (which clears `left_at` on the same row, `src/server/programs.ts`) never restores leadership. Only a site admin or a current leader of that program can make them a leader again.

Leaders appoint and remove leaders within their own program, including stepping down themselves; they can't touch another program's roles. A program may be left with no leaders: site admins can always appoint one.

"Program members" in the permission grid means the program's active participants, leaders included. It is an audience, not a third stored role. Everyone else signed in is an IS member, the grid's **Everyone** column.

### Closed programs

> **Requirement for the roles module.** Profile fields relies on this existing behaviour staying as it is.

Who gets into a program is already decided by `programs.signups_open` (existing). While it is false, the Join button is disabled and `joinProgram` refuses with `signups_closed`; only a site admin adds participants, on `/admin/programs/[id]`. Intentional Ventures runs this way: by invitation only. This spec doesn't change that: leaders appoint leaders among existing participants but don't enroll anyone. A closed program still appears on `/programs`; only its fields and answers are hidden.

## Approaches considered

Where to store answers:

1. **Normalized tables with typed value columns (chosen).** One row per answer, one per selected choice. SQL-queryable, the database enforces types and valid choices.
2. **JSONB column on `iv_profile_extensions`.** Rejected: not queryable the way the owner wants, and IV-specific.
3. **A third-party form library (SurveyJS, react-jsonschema-form, Form.io) or hosted tool (Tally, Typeform).** Rejected: they store definitions and answers as JSON or outside our database, and SurveyJS Creator needs a paid licence. The storage model is the hard part and none provides it. Built in-house on Drizzle, Hono and the existing UI components; no new dependency.

Where leaders manage fields:

- **A. `/programs/[slug]/manage`, open to that program's leaders and site admins (chosen).** One page, one access check.
- **B. Open `/admin/programs/[id]` to leaders.** Rejected: `/admin` sits behind the all-or-nothing `requireAdmin`; per-program exceptions on every admin route are an easy way to leak access.
- **C. Separate admin and leader pages.** Rejected: two copies of the same editor.

## Data model

All changes are additive and follow expand-contract (`docs/strategy-committing.md`): dispatch `prod:db:expand` before the PR merges. Each new table enables RLS with no policies, like every other table.

### `profile_programs.role` (new column)

> **Requirement for the roles module.** One way to store the leader role; the roles module decides the actual storage.

```ts
role: text("role").notNull().default("participant"),
// check: role IN ('participant', 'leader')
```

### `profile_fields`

| Column                     | Type                              | Notes                                                       |
| -------------------------- | --------------------------------- | ----------------------------------------------------------- |
| `id`                       | uuid PK                           |                                                             |
| `program_id`               | uuid FK → `programs.id`, cascade  |                                                             |
| `label`                    | text not null                     | The question as shown                                       |
| `help_text`                | text                              | Optional hint under the label                               |
| `type`                     | text not null                     | check: `text`, `long_text`, `single_choice`, `multi_choice` |
| `required`                 | boolean not null default false    |                                                             |
| `position`                 | integer not null                  | Display order within the program                            |
| `retired_at`               | timestamptz                       | Set instead of deleting once a field has answers            |
| `created_by`               | uuid FK → `profiles.id`, set null |                                                             |
| `created_at`, `updated_at` | timestamptz                       |                                                             |

Index on `(program_id, position)`.

### `profile_field_options`

| Column       | Type                                   | Notes |
| ------------ | -------------------------------------- | ----- |
| `id`         | uuid PK                                |       |
| `field_id`   | uuid FK → `profile_fields.id`, cascade |       |
| `label`      | text not null                          |       |
| `position`   | integer not null                       |       |
| `retired_at` | timestamptz                            |       |

Unique `(id, field_id)`, the target of the composite FK below.

### `profile_field_values`

One row per text answer; one row per selected option for choice fields.

| Column       | Type                                   | Notes                                     |
| ------------ | -------------------------------------- | ----------------------------------------- |
| `id`         | uuid PK                                |                                           |
| `field_id`   | uuid FK → `profile_fields.id`, cascade |                                           |
| `profile_id` | uuid FK → `profiles.id`, cascade       | Whose answer it is                        |
| `value_text` | text                                   | For `text` and `long_text`                |
| `option_id`  | uuid                                   | For choice fields                         |
| `updated_by` | uuid FK → `profiles.id`, set null      | Who last wrote it (self, leader or admin) |
| `updated_at` | timestamptz                            |                                           |

Constraints:

- check: exactly one of `value_text`, `option_id` is non-null.
- FK `(option_id, field_id)` → `profile_field_options(id, field_id)`: an answer can only pick an option of its own field.
- Partial unique `(field_id, profile_id) WHERE option_id IS NULL`: one text answer per person per field.
- Unique `(field_id, profile_id, option_id)`: a choice is selected at most once.
- Index on `(profile_id)` for profile reads.

Which value column a row uses, and that a `single_choice` answer has at most one row, are enforced by the API, which knows the field's type.

### `profile_field_permissions`

> **Requirement for the roles module.** The grid's storage. If the roles module provides a generic grant table for any object (a field, an arts project, a fund), profile fields uses that instead of this table.

One row per checked box.

| Column     | Type                                   | Notes                                                  |
| ---------- | -------------------------------------- | ------------------------------------------------------ |
| `field_id` | uuid FK → `profile_fields.id`, cascade |                                                        |
| `action`   | text                                   | check: `view`, `edit`, `delete`                        |
| `audience` | text                                   | check: `admin`, `leader`, `member`, `everyone`, `self` |

PK `(field_id, action, audience)`.

### Example queries

```sql
-- IV participants whose "Venture stage" is "Seed"
SELECT p.display_name
FROM profile_field_values v
JOIN profile_fields f ON f.id = v.field_id
JOIN profile_field_options o ON o.id = v.option_id
JOIN profiles p ON p.id = v.profile_id
JOIN programs pr ON pr.id = f.program_id
WHERE pr.slug = 'intentional-ventures' AND f.label = 'Venture stage' AND o.label = 'Seed';

-- Who can view field X
SELECT audience FROM profile_field_permissions WHERE field_id = $1 AND action = 'view';
```

## Permissions

> **Requirement for the roles module.** This whole section is what profile fields needs the permission rules to do. The roles module specifies and builds them; profile fields calls them and does not implement its own.

### Audiences

Only an active account sees anything. Every route is behind `requireAuth`, so signed-out visitors get nothing, and a viewer whose profile is deactivated (`profiles.deactivated_at` set) belongs to no audience at all, not even **self**: every field read and write returns `404` until the account is reactivated.

For an active viewer looking at a subject's answer to a field of program P, the viewer belongs to:

- **everyone** — always (every signed-in member with an active account).
- **self** — viewer is the subject.
- **member** — viewer has an active `profile_programs` row for P (`left_at IS NULL`, P not archived). Leaders count as members.
- **leader** — viewer's active row for P has `role = 'leader'` (and, like every audience, the viewer's account is active).
- **admin** — viewer's `profiles.is_admin` is true, and the viewer is not an E2E-capped account (`isE2EAccount`).

An action is allowed when any of the viewer's audiences has that action checked. The grid's columns read **Admin, Leaders, Program members, Everyone, The person**; the stored audience values stay `admin`, `leader`, `member`, `everyone`, `self`. Admins get no implicit bypass on answers: the Admin column decides, which matches the existing program-feature rule that admins get no bypass.

### Actions

- **View** — see the answer.
- **Edit** — create or change the answer.
- **Delete** — clear the answer (delete its value rows). Deleting the field itself is a management action, not part of the grid.

The grid editor auto-checks View when Edit or Delete is checked for the same audience; the server still checks each action on its own.

### Whose answers show

A subject's answers for P are shown only while the subject is an active participant of P. When someone leaves, their answers stay in the database (queryable in SQL) and reappear if they rejoin. There is no export screen in this version.

Hidden members (`profiles.hidden`) stay invisible to non-admins, as everywhere else. The same goes for deactivated members (`profiles.deactivated_at` set): their answers are shown only to admins (through the Admin column), never to leaders, program members or Everyone, and they stay in the database, reappearing if the account is reactivated.

### A field you can't view doesn't exist for you

A viewer who has no View on a field (through any audience) and can't manage its program gets nothing that reveals it: not its label, help text, type, options or grid, and not a count of fields.

- Reads return only fields the viewer may view; the rest are left out, not marked hidden.
- A write or delete on such a field returns `404`, the same as a missing field, never `403`.
- `/programs/[slug]/manage` and the manager-only routes return `404` to non-managers.
- A program section on `/me` or `/members/[id]` appears only if the viewer may view at least one of its fields there.
- The "who can read it" note on `/me` is shown only to the person answering and managers.

`403` is kept for a viewer who can see a field but lacks the action (a program member trying to edit someone else's answer).

### Defaults for a new field

|        | Admin | Leaders | Program members | Everyone | The person |
| ------ | ----- | ------- | --------------- | -------- | ---------- |
| View   | ✓     | ✓       | ✓               |          | ✓          |
| Edit   | ✓     |         |                 |          | ✓          |
| Delete | ✓     |         |                 |          | ✓          |

Everyone in the program can read; the person and admins can change. Everyone is off by default, so a new field is invisible to IS members outside the program until a manager ticks it.

### Managing fields

`canManageProgram(userId, programId)` is true for site admins (not E2E-capped) and for active leaders of that program, and false for anyone whose account is deactivated (`profiles.deactivated_at` set), admin or leader. A deactivated leader keeps the role on their row but can't use it until reactivated. It gates every field, option and permission write and the manage page. Leaders may set any of the 15 checkboxes on their program's fields, including the Admin column.

One server module owns these rules (the roles module's, not `src/server/profile-fields.ts`), and every route goes through it, so UI and API can't disagree.

## Field lifecycle

- **Create, rename, edit help text, toggle required, reorder:** any time.
- **Change type:** only while the field has no answers.
- **Delete:** a hard delete while the field has no answers; once it has any, **retire** instead (`retired_at`). Retired fields are hidden from profiles and the answer form, keep their answers, and can be restored from the manage page.
- **Options:** add, rename and reorder any time; an option with answers is retired, not deleted. Renaming an option relabels existing answers, which is intended.
- **Required:** marks the field and prompts the participant on `/me`; it never blocks joining a program or saving other fields.

## Pages

### `/programs/[slug]/manage` (new)

For the program's leaders and site admins; anyone else gets the existing "not found" treatment. Linked from the program page for those who can manage, and from `/admin/programs/[id]`.

A **Profile fields** section:

```
Profile fields                                   [+ Add field]
  ≡ Venture stage        single choice   required   [Edit] [Retire]
  ≡ Investment thesis    long text                  [Edit] [Retire]
  Retired (1) ▸

Edit field
  Label [Venture stage        ]  Help text [               ]
  Type  (single choice ▾)        [x] Required
  Options  ≡ Idea  ≡ Seed  ≡ Growth   [+ option]
  Permissions   Admin  Leaders  Program members  Everyone  The person
     View        [x]    [x]          [x]           [ ]        [x]
     Edit        [x]    [ ]          [ ]           [ ]        [x]
     Delete      [x]    [ ]          [ ]           [ ]        [x]
```

The page is built so other leader tools can be added as sections later.

### `/admin/programs/[id]` (existing)

> **Requirement for the roles module.** Appointing leaders, and the screens for it, belong to the roles module.

The roster gains a **Leader** toggle per participant, and a link to the manage page. The same toggle appears for leaders in a **Leaders** list on the manage page (participants of that program only).

### `/me` (existing)

A new **Program profiles** tab beside Profile and Settings, with a section per active program that has fields the user may view or edit: their answers, editable where the grid gives **User** edit, required fields flagged, and a banner when a required field is unanswered. Each field shows a short note of who can read it, derived from its View row.

### `/members/[id]` (existing)

A section per program the viewer and subject share (or that the viewer can see through Everyone or Admin), listing the fields the viewer may view. Where the viewer has Edit or Delete on someone else's answer (a leader, say), an inline edit control.

## API

Under the existing Hono app (`src/server/api.ts`), all behind `requireAuth`, with handlers in `src/server/profile-fields.ts`:

| Route                                                                | Who               | Purpose                                                       |
| -------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------- |
| `GET /api/programs/:id/profile-fields`                               | managers          | All fields, options and grids, including retired              |
| `POST /api/programs/:id/profile-fields`                              | managers          | Create a field (with options and grid)                        |
| `PATCH /api/programs/:id/profile-fields/:fieldId`                    | managers          | Edit, reorder, retire/restore                                 |
| `DELETE /api/programs/:id/profile-fields/:fieldId`                   | managers          | Hard delete (409 if it has answers)                           |
| `PUT /api/programs/:id/profile-fields/:fieldId/permissions`          | managers          | Replace the grid                                              |
| `POST/PATCH/DELETE …/:fieldId/options[/:optionId]`                   | managers          | Option add, rename, reorder, retire                           |
| `GET /api/members/:profileId/profile-fields`                         | any member        | The subject's answers the viewer may view, grouped by program |
| `PUT /api/programs/:id/profile-fields/:fieldId/values/:profileId`    | per grid (Edit)   | Set an answer (text, option id, or option id list)            |
| `DELETE /api/programs/:id/profile-fields/:fieldId/values/:profileId` | per grid (Delete) | Clear an answer                                               |
| `PATCH /api/programs/:id/participants/:profileId/role`               | managers          | Set `role` (participant or leader); roles module, see Roles   |

A missing, archived or other-program field returns `404`, and so does any field the viewer may not view (see "A field you can't view doesn't exist for you"). A field the viewer can see but not act on returns `403`. Clients call these through `apiClient`.

Replacing a multi-choice answer is a delete plus inserts. Write it as one SQL statement (a data-modifying CTE) rather than a multi-statement transaction; see `docs/strategy-db-transactions.md` for why.

## Seed and tests

- `scripts/seed-dev.json` / `seed-dev.ts`: make Aria Chen a leader of Intentional Ventures and give IV a few sample fields of each type with answers, so the feature is visible after `npm run seed:dev`.
- Functional tests: the audience resolver (each audience, leaders as members, left participants, archived programs, E2E-capped admins, hidden members, deactivated subjects shown only to admins), each route's allow/deny, that a deactivated viewer and an outsider to a closed program each get `404` and no field metadata from every read and write route, the field lifecycle rules, and the database constraints.
- E2E runs against Vercel previews that share the production database, and no E2E account is a leader or has a program to configure (the E2E admin is capped to read-only routes). So leader and field-management flows are covered by functional tests against the local database only, and this feature adds no E2E spec that writes program data. A later E2E (a seeded test program plus a leader account in `src/server/test-reset.ts`) is a separate decision for the team.

## Mockups

Static mockups, not app code. Source: `mockups.html` in this folder; each PNG is one `<section>` of it rendered at 1280 px wide by `render-mockups.cjs` (run `node docs/design-profile-fields/render-mockups.cjs` from the repo root). Yellow notes are annotations, not UI.

**Manage page — field list and field editor** (`/programs/[slug]/manage`, leaders and site admins)

![Manage page](manage.png)

**Manage page — Leaders tab** (leaders and site admins appoint or remove leaders; a requirement for the roles module)

![Leaders tab on the manage page](leaders.png)

**Permission grid — View auto-ticked when Edit or Delete is ticked**

![Permission grid](grid.png)

**`/me` — Program profiles tab** (the participant answers)

![Program profiles tab on /me](me.png)

**`/members/[id]` — program answers on someone's profile** (viewed by an IV leader)

![Member profile with program answers](member.png)

**`/admin/programs/[id]` — leader toggle and link to the manage page** (site admins)

![Admin roster with leader toggle](admin.png)

## Decisions (2026-12-12)

1. **Edit vs Delete.** Edit may change an answer but never leave it blank: a `PUT` that would empty a text answer, or leave a choice field with no option selected, is rejected (`400`) unless it comes through `DELETE`, which needs the Delete permission.
2. **IV's `iv_role` is retired in favour of the program leader role.** Holders of `iv_role = 'admin'` become leaders of the IV program (`profile_programs.role = 'leader'`), and IV's admin tier (`isIVAdmin` in `src/server/iv/access.ts`) reads the generic leader role instead of `iv_role`. The column is then dropped. `iv_profile_extensions` keeps `headline` and `dashboard_config`. This work lives on the `IV-setup` branch; see "Retiring `iv_role`" below.

## Retiring `iv_role`

> **Requirement for the roles module.** Recorded here because profile fields raised it; the roles module owns the switch.

`iv_role` exists only on the unmerged `IV-setup` branch, in migration `0023_add_iv_platform_scaffold.sql` (as of `IV-setup` at `d8ef675`); `main` and production have no IV tables yet. So the switch is a code change, not a production data migration, provided it happens in this order:

1. **Ship `profile_programs.role` to `main` first**, on its own. If `IV-setup` merged first, `iv_role` would reach production and removing it would need its own contract migration.
2. **Cancel the stale expand run.** `prod:db:expand` run `47428237101`, dispatched 2026-12-04, is still waiting for approval; approving it would create `iv_role` in production. Cancel it rather than leave it pending.
3. **On `IV-setup`, after rebasing onto that,** switch to the leader role. `isIVAdmin` stays as a flag (about twenty IV files only read it) but is computed as `isSiteAdmin || (isParticipant && role = 'leader')`, and false for a deactivated account (today `resolveIVViewer` reads `deactivated_at` but ignores it). The files that change:
   - `src/server/iv/schema.ts` and `0023`: drop `iv_role` and the `iv_profile_extensions_role` check before `0023` reaches production.
   - `src/server/iv/access.ts`: the `isIVAdmin` rule above.
   - `src/server/iv/admin.ts` (`listIVAdminMembers`, `enrollIVMember`, `updateIVMemberRole`) and `src/server/iv/treasury-routes.ts` (`/admin/members` enroll and role routes): read and write `profile_programs.role`, through the same code as the generic role route.
   - `src/lib/iv/types.ts` (`IVRole`, `IV_ROLES`) and the `/iv/system` panel (`src/components/iv/treasury/iv-admin-panel.tsx`, `system-client.tsx`): Make Admin / Set Member become Make leader / Remove leader.
   - `scripts/seed-iv-dev.ts`: Aria becomes an IV leader.
   - The eight IV functional test files that set `ivRole` (`tests/functional/server/iv-*.test.ts`).

Behaviour that changes with it: today `iv_role` survives leaving IV, so a re-enrolled admin is an admin again, and the enroll route can grant admin in the same call. Under the generic role, leaving resets to participant, and leadership is granted only by appointing an existing participant.

### Open question

**Do IV leaders keep the power to enroll people into IV?** `enrollIVMember` lets an IV admin add any member to IV, bypassing `signups_open`. This spec says only site admins add participants to a closed program and leaders don't enroll anyone. Either IV's enroll route becomes site-admin only, or program leaders gain an enroll power (for IV only, or for every program). The roles module settles it, with the program owners, before the `IV-setup` switch.

## Docs to update

`AGENTS.md` key docs (this file) and a `docs/devjournal.md` entry proposed in chat for approval. The leader role in `docs/design-programs.md` is the roles module's to document.

## Left to the builder

- Component structure, query keys and caching for the new sections.
- Reorder interaction (drag handle or up/down buttons).
- Exact copy and empty states.
- Whether option and permission writes are separate routes or folded into the field `PATCH`.
- Migration file naming and the order of PRs, after the roles module's parts land.
