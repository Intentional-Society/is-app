# Design — Access control

Status: as built for IV and IV-program events, 2026-12-16; network and role keys are design only. Authors: James and Claude.

One model decides who can see an object, across IV objects and events. It is relationship-based access control (ReBAC): access follows from explicit membership edges between people and groups.

## The check

Each object stores `visible_to`, a list of access keys. A viewer sees the object when `visible_to` shares a key with the viewer's own keys: one SQL overlap, `visible_to && $viewerKeys`, the same for every object type.

Two rules sit outside the list:

- The creator always sees their own object.
- IV admins (site admins, or IV participants with `iv_role = 'admin'`) see every IV object, IV-program events included, whose list is non-empty.

An empty list means the creator only. It is the column default, so a write that forgets to set it fails closed.

## Keys

| Key            | Grants                                                                  |
| -------------- | ----------------------------------------------------------------------- |
| `public`       | everyone, signed out too                                                |
| `web`          | every signed-in IS Web member                                           |
| `profile:<id>` | that member                                                             |
| `program:<id>` | the program's current participants (`profile_programs.left_at IS NULL`) |
| `entity:<id>`  | the entity's members, directly or through a group                       |
| `event:<id>`   | the event's invitees, directly or through a program                     |

Reserved for later: `entity:<id>#<role>` (members with that role) and `net2:<id>[:<min depth>]` ([network keys](#network-keys)).

Keys are text, built and checked in `src/lib/access.ts`. The database does not check the format, so a new kind needs code but no migration. A key naming a deleted row grants nobody.

## Viewer keys

Computed once per request (`resolveAccessKeys` in `src/server/access.ts`):

- `public`, plus `web` when signed in, plus `profile:<own id>`
- `program:<id>` for each program the viewer currently participates in
- `event:<id>` for each event whose `event_invitees` names the viewer or one of the viewer's programs
- `entity:<id>` for each entity whose `iv_entity_members` names the viewer, one of the viewer's programs, or an entity already in the set. A recursive CTE collects these; `UNION` stops it on a cycle. Archived entities grant nothing.

The graph is small (dozens of groups), so this costs one fast query per request, and no stored list needs rewriting when membership changes.

## Explicit membership

Only membership rows nest groups: an `iv_entity_members` row naming an entity or a program, or an `event_invitees` row naming a program. Business relations (`iv_entity_relations`: funding, proposals, sub-projects, partnerships) and tags grant nothing, so editing them never changes who sees what. A grant that should follow another graph names it with its own key kind.

A row "X is a member of Y" gives X's members everything shared with Y. A fund made a member of a venture gives the fund's people the venture's material (oversight); a venture made a member of its fund gives the venture's people the fund's.

## Network keys

Not built. `net2:<P>` grants people within two hops of P in `relations`:

- Hops follow P's outgoing relations only, so nobody joins an audience by rating P.
- Hint rows (`is_hint`) do not count.
- An optional minimum depth per hop (`net2:<P>:3`) narrows it; in a network of this size two hops may reach most members.
- Authors name only their own network.
- The audience follows the live graph: a new relation widens it, a removed one narrows it.
- The traversal can return the path, so the UI can say why someone sees an object ("via Alice").

## Authoring presets

The IV API takes and returns `access: { audience, entityIds }`, and the server turns an audience into keys (`src/server/iv/access.ts`). A stored list that matches no preset reads back as `custom`, and an edit form leaves it alone unless the author picks a preset. Custom sharing (people, other programs) can come later in the same column.

| Preset       | `visible_to`                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------- |
| Public       | `{public}`                                                                                                    |
| IS Web       | `{web}`                                                                                                       |
| IV           | `{program:<IV program>}`                                                                                      |
| Members of … | `{entity:<id>, …}`: the entity itself, or the entities chosen for a document, or a decision's tagged entities |
| Only me      | `{}`                                                                                                          |

A decision's tags say what it is about; choosing "Members of" writes the keys once, and later tag edits leave them alone.

## Events

`events.visible_to` replaces `events.visibility` ([design-events.md](design-events.md#visibility)):

| `visibility` | `visible_to`                      |
| ------------ | --------------------------------- |
| `invitees`   | `{event:<self>}`                  |
| `program`    | `{event:<self>, program:<owner>}` |
| `web`        | `{web}`                           |
| `public`     | `{public}`                        |

Migration 0023 backfills existing rows. The IV meeting forms still offer the four tiers, and the server writes both columns; `visibility` stays until a contract migration drops it. `event_invitees` keeps its other job: who gets a calendar invite. A `public` event is visible to signed-out visitors wherever the app shows events to them.

Minutes published from a meeting to the Learning Commons copy the event's `visible_to`, so they reach the meeting's own audience, invitees included.

## Enforcement

In app code. List queries filter in SQL (`ivVisibleTo`), so pages and counts contain only visible rows; single-row reads and the activity feed check loaded rows with the same rule (`canSeeIV`). RLS stays enabled with no policies: the Data API is disabled, and nothing but the app reads the database.

## Open

- Role keys and network keys.
- Edit permissions are still role logic (`canEditEntity`); the same graph can carry editor relations later.
- `event_invitees` naming an entity.
- Adding a group member to an entity: the schema takes it, the API and UI do not yet. Member lists and counts show people only.
- A GIN index on `visible_to`, once tables grow.
