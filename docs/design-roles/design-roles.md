# Design — Roles module (strawman)

Status: strawman for James to take over and rework; nothing here is decided. Last updated 2026-12-18. Requirements: issue #754.

## Intent

Several program features need to say who may do what, and each is about to invent its own answer: profile fields (`docs/design-profile-fields/design-profile-fields.md` on the `Profile-Fields` branch) need per-field View / Edit / Delete rules, IV has its own admin role (`iv_role`, on `IV-setup`), and the arts program's projects and a fund management system are coming.

The roles module is one place that answers "may this person do this action to this thing?" for all of them: program roles, who can manage a program, audiences, per-object permission grids, and the rules that apply everywhere (active accounts only, closed programs, hiding what you can't see). Features declare their objects and actions; the module checks them.

## Goals

- A program leader role, with any number of leaders per program, distinct from site admins.
- One check, `can(user, action, object)`, and one listing, `listVisible(user, objectType, scope)`, used by every feature's routes and pages.
- A per-object grid of actions × audiences that a feature can attach to its own objects and let program managers edit.
- Rules that hold for every feature without each re-implementing them: active accounts only, archived programs are gone, objects you can't view don't exist for you.
- Membership and permissions stay in Postgres, so feature data can be joined against them in plain SQL.

## Non-goals

- Changing who joins programs. `programs.signups_open` and admin enrollment stay as they are (`docs/design-programs.md`).
- Moving existing features (message box, wishes) onto the module in its first version. They can adopt it later.
- A general policy language, attribute-based rules, or time-limited grants.
- An external authorization service (SpiceDB, OpenFGA, Ory Keto, Permify).

## Anti-goals

- A rule only the UI enforces.
- A program leader reaching another program's data, or any `/admin` tool.
- Two sources of truth for membership (for example, a tuple store kept in sync with `profile_programs`).

## Approaches considered

1. **Each feature hardcodes its own checks (status quo).** `getFeatureAccess` answers "participant or not" and each feature decides the rest, as the message box does with its visibility setting. Cheap for one feature; with four, the rules drift and leader logic gets written four times.
2. **Relationship-based access control (ReBAC) inside Postgres (strawman's pick).** The model of Google's Zanzibar paper (subjects hold relations to objects, rules derive permissions from relations, a grant can name a whole group such as "this program's members"), implemented as a TypeScript module over our own tables. Keeps SQL joins and one database; the rules live in one file.
3. **An external Zanzibar service (SpiceDB or OpenFGA).** The real thing, with a schema language and fast lookups at huge scale. Rejected for now: membership would have to be dual-written with no shared transaction (fragile over the Supabase pooler, `docs/strategy-db-transactions.md`), feature queries could no longer join permissions in SQL, and we have hundreds of members, not billions of objects. Approach 2 keeps the same concepts, so moving later is a mapping exercise.
4. **Postgres row-level security.** Rejected: the app connects as `postgres`, which bypasses RLS by design (`src/server/schema.ts`); RLS stays the backstop it is today.

## Concepts

| Term     | Meaning                                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------------------------- |
| Subject  | A signed-in member with an active account.                                                                          |
| Object   | A thing a feature owns: a profile field, an arts project, a fund. Every object belongs to one program.              |
| Role     | A standing relation of a person to a program (participant, leader) or to one object (a fund's treasurer).           |
| Action   | A verb a feature defines for its objects: `view`, `edit`, `delete`, or its own (`approve` for a fund disbursement). |
| Audience | A group a grant names: `admin`, `leader`, `member`, `everyone`, `self`, or an object role.                          |
| Grant    | "Audience A may do action X on object O", one ticked box in a grid.                                                 |

## Roles

### Site admin (existing)

`profiles.is_admin`, whole app. E2E accounts keep their cap (`isE2EAccount`, `E2E_ADMIN_READS`) and never count as admins here.

### Program roles (new)

Stored on the membership row:

```ts
// profile_programs
role: text("role").notNull().default("participant"),
// check: role IN ('participant', 'leader')
```

- A leader is also a participant. "Program members" (the `member` audience) means all active participants, leaders included.
- Leaving a program (`left_at` set) resets `role` to `participant`, so rejoining never restores leadership.
- Leaders appoint and remove leaders within their own program and can step down; site admins can do the same for any program. A program may have no leaders.
- Leaders don't enroll or remove participants (open question 2).

### Object roles (new, optional per feature)

Some objects need people attached to them rather than to the program: a fund's treasurer, an arts project's lead. IV already does this with `iv_entity_members.role` (`owner`, `co_host`, `member`) on `IV-setup`. Strawman: one shared table instead of one per feature.

| Column        | Type                             | Notes                                        |
| ------------- | -------------------------------- | -------------------------------------------- |
| `object_type` | text                             | Registry key, e.g. `fund`                    |
| `object_id`   | uuid                             | No FK (polymorphic, as `reactions` does)     |
| `profile_id`  | uuid FK → `profiles.id`, cascade |                                              |
| `role`        | text                             | Checked in code against the type's role list |

PK `(object_type, object_id, profile_id, role)`. A feature may keep its own table instead if it needs extra columns; open question 4.

### Active accounts only

A subject whose `profiles.deactivated_at` is set has no roles and belongs to no audience, not even `self`, until reactivated. That covers managing too: a deactivated leader or admin can't manage anything. A deactivated person's own data (answers, memberships) is shown only to admins and is kept.

## Object types

Each feature registers its object types in one file, `src/lib/access/registry.ts`, next to the program-features registry:

```ts
defineObjectType("profile_field", {
  program: (id) => /* SQL: the field's program_id */,
  actions: ["view", "edit", "delete"],
  perSubject: true,                 // grants apply to each person's answer; enables `self`
  objectRoles: [],
  defaultGrants: { view: ["admin", "leader", "member", "self"], edit: ["admin", "self"], delete: ["admin", "self"] },
  hiddenWhenNotViewable: true,
});

defineObjectType("fund", {
  program: (id) => /* SQL */,
  actions: ["view", "edit", "approve"],
  objectRoles: ["treasurer", "approver"],
  defaultGrants: { view: ["leader", "member"], edit: ["treasurer"], approve: ["approver", "leader"] },
  hiddenWhenNotViewable: true,
});
```

The fund and arts entries are illustrations; their features decide their own actions and defaults.

## Grants

One table for every feature's grid:

| Column        | Type | Notes                                                              |
| ------------- | ---- | ------------------------------------------------------------------ |
| `object_type` | text | Registry key                                                       |
| `object_id`   | uuid | No FK; the feature deletes grants when it deletes the object       |
| `action`      | text | Checked in code against the type's actions                         |
| `audience`    | text | `admin`, `leader`, `member`, `everyone`, `self`, or an object role |

PK `(object_type, object_id, action, audience)`; index on `(object_type, object_id)`. Name: `access_grants`, not anything with "relation" in it, since `relations` is the member relationship web (`docs/design-relations.md`).

New objects get their type's `defaultGrants`. Program managers edit the grid; the UI auto-ticks `view` when another action is ticked, and the server still checks each action on its own.

## Rules

For subject S, action X, object O in program P:

1. S's account is active, else deny.
2. P exists and isn't archived, else not found.
3. S's audiences for O: `everyone`; `self` if O is per-subject and S is the subject; `member` if S has an active `profile_programs` row for P; `leader` if that row's role is `leader`; `admin` if S is a site admin (not E2E-capped); each object role S holds on O.
4. Allowed if any of S's audiences has a grant for X on O. Admins get no bypass: the Admin column decides, matching the program-features rule.

Managing (editing grids, appointing leaders, the feature's own management actions) is `canManage(S, P)`: S is active and either a site admin or a leader of P.

Per-subject data of a deactivated or hidden person is shown only to audiences that include `admin`.

## Can't view means it doesn't exist

For a type with `hiddenWhenNotViewable`, a subject without `view` on an object (and who can't manage its program) gets nothing that reveals it: listings leave it out, and any read or write returns `404`, the same as a missing object. `403` is for an object the subject can see but can't act on.

This is stricter than today's program-features rule, where a feature page's existence is public and a non-participant gets `403 not_participant` (`docs/design-programs.md`). Existing features keep that; new object types choose.

## Module API

`src/server/access.ts`:

| Function                                              | Returns                                                                  |
| ----------------------------------------------------- | ------------------------------------------------------------------------ |
| `can(user, action, objectType, objectId, subjectId?)` | `"allow"`, `"forbidden"` (403) or `"not_found"` (404)                    |
| `listVisible(user, objectType, programId)`            | Ids of objects of that type the user may view, as a SQL subquery to join |
| `canManage(user, programId)`                          | boolean                                                                  |
| `requireAccess(action, objectType, idParam)`          | Hono middleware wrapping `can`                                           |
| `setProgramRole(actor, programId, profileId, role)`   | Appoint or remove a leader; managers only                                |
| `setGrants(actor, objectType, objectId, grid)`        | Replace an object's grid; managers only                                  |

`listVisible` returning SQL rather than an id list is what keeps feature queries joinable ("IV participants at seed stage that I may see" stays one query).

Routes:

| Route                                                  | Who      | Purpose                        |
| ------------------------------------------------------ | -------- | ------------------------------ |
| `PATCH /api/programs/:id/participants/:profileId/role` | managers | Appoint or remove a leader     |
| `GET/PUT /api/access/:objectType/:objectId/grants`     | managers | Read or replace an object grid |

## Pages

- **`/programs/[slug]/manage` (new):** a shell owned by this module, open to the program's managers and `404` for everyone else. It has a **Leaders** tab (participants with a leader toggle, step down), and features add their own tabs (profile fields, arts projects, funds). Mockups: `leaders.png` and `manage.png` in `docs/design-profile-fields/` on `Profile-Fields`.
- **`/admin/programs/[id]` (existing):** a leader toggle per participant and a link to the manage page.
- **A shared grid editor component**, used by every feature's object editor.

## Retiring IV's `iv_role`

On `IV-setup` (at `d8ef675`), `iv_profile_extensions.iv_role` (`member`/`admin`, migration `0023`) gives IV admins their powers through `isIVAdmin`. Decision: retire it for the program leader role; IV admins become IV leaders. The steps and files are in the profile fields spec, "Retiring `iv_role`". In short:

1. Ship `profile_programs.role` to `main` first, so `iv_role` never reaches production.
2. Cancel the waiting `prod:db:expand` run `47428237101` (2026-12-04), which would create `iv_role` in production if approved.
3. On `IV-setup`: compute `isIVAdmin` as `canManage(user, ivProgram)`, drop `iv_role` from `0023`, switch the `/iv/system` panel, seed and tests.

IV's `iv_entity_members` roles are a candidate for the shared object-roles table (open question 4).

## Order of work

1. This spec, reworked and approved by James.
2. Expand: `profile_programs.role`, `access_grants`, `access_object_roles`; `src/server/access.ts` with `canManage` and `can`; the leader toggle on `/admin/programs/[id]`. Ships alone.
3. The manage page shell with the Leaders tab.
4. Profile fields on top of it (`Profile-Fields`), then IV's switch, then arts projects and funds as they're specified.

## Tests

Functional tests for the rules (each audience, leaders as members, left participants, archived programs, E2E-capped admins, deactivated subjects and viewers, hidden subjects, object roles), `404` versus `403` for hidden and visible objects, `listVisible` joined in a query, and the role and grant routes' allow and deny. As with profile fields, no E2E account is a leader, so leader flows are covered by functional tests against the local database.

## Open questions for James

1. **One manage power or several?** Strawman: one `canManage` per program (site admins and leaders). The alternative is per-feature powers (manage fields, manage arts projects, manage funds), with leaders as the default holders and object roles for finer control.
2. **Do leaders enroll participants?** IV admins can today (`enrollIVMember`, bypassing `signups_open`). Strawman: no, enrolling stays with site admins; IV's enroll route becomes site-admin only.
3. **More program roles?** Strawman has two (participant, leader). An arts or fund feature may want a program-wide role such as `steward` rather than an object role.
4. **Shared object-roles table or per-feature tables?** Strawman: shared, with IV's `iv_entity_members` as the first candidate to fold in.
5. **Should existing features adopt the module?** The message box's visibility setting and `getFeatureAccess` could become grants; strawman leaves them alone for the first version.
6. **Can leaders tick the Admin column?** Strawman: yes, as profile fields assumes; the alternative is that only site admins change admin access.

## Docs to update

`docs/design-programs.md` (program roles, the manage page, the access rule's relation to this module), `AGENTS.md` key docs, and a `docs/devjournal.md` entry proposed in chat for approval.
