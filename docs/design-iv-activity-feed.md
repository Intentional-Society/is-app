# Design — IV activity feed

Status: v1 built 2026-12-10 on `victor/iv-dev` (from `IV-setup`). Proposed and reviewed by Mariah, Naryan, James and Victor in the IV build session that day.

## What it is

A running log of individual actions in Intentional Ventures, newest first. Each item names a person, says what they did, links to the thing they did it to, and carries its date: "Bo commented on Commons Atlas", "Leila added "Fund thesis draft" to the Learning Commons". Members see it as a widget at the top of the IV dashboard and as a full log at `/iv/activity`.

It reads the tables that already record each action. There is no activity log table and no migration, and nothing writes to the feed.

## What a member sees

- **Activity Feed widget** (`activity_feed`). First in the default dashboard; members add, move or remove it in Customize Dashboard like any widget. It shows the three newest items, then "Show 20 more" adds 20 at a time inside a fixed-height scroll area, so the dashboard below stays put. "See all activity" opens `/iv/activity` with the same sources.
- **Source picker.** In Customize Dashboard the feed's row lists the nine sources as checkboxes, all ticked by default. All ticked is stored as no list (`config: {}`), so a source added later reaches everyone who never narrowed theirs. Save refuses a feed with none ticked.
- **`/iv/activity`.** The whole log, 20 at a time, with a filter chip per source. `?sources=a,b` preselects chips. IV participants and IV admins only; anyone else gets not-found, like other IV member pages.

## Sources

The feed is for IV participants and IV admins. Within it, each item is shown only if the viewer could see what it points at elsewhere in IV, by that object's `visible_to` keys (`canSeeIV`, [design-access-control.md](design-access-control.md)).

| Source key          | Reads                                                 | Person        | Time          | Shown when                                                                                         |
| ------------------- | ----------------------------------------------------- | ------------- | ------------- | -------------------------------------------------------------------------------------------------- |
| `member_joined`     | `profile_programs` for the IV program, `left_at` null | the member    | `assigned_at` | always                                                                                             |
| `entity_created`    | `iv_entities`, not archived                           | `created_by`  | `created_at`  | the entity's keys                                                                                  |
| `entity_joined`     | `iv_entity_members`                                   | the member    | `joined_at`   | the entity's keys; skips the creator's own owner row                                               |
| `entity_updated`    | `iv_entity_versions`                                  | `edited_by`   | `created_at`  | the entity's keys; skips each entity's first version, written at creation                          |
| `comment_posted`    | shared `comments`, IV `commentable_type`s only        | `author_id`   | `created_at`  | the target's rule as `comments.ts` applies it                                                      |
| `document_added`    | `iv_documents`                                        | `uploaded_by` | `created_at`  | the document's keys                                                                                |
| `event_scheduled`   | the IV program's published `events`                   | `created_by`  | `created_at`  | the event's keys                                                                                   |
| `decision_recorded` | `iv_decisions`                                        | `created_by`  | `decided_at`  | the decision's keys                                                                                |
| `money_moved`       | `iv_transactions`                                     | `created_by`  | `occurred_at` | every viewer (agreed in review); the linked fund or venture is named only if the viewer can see it |

In every source, an item whose person is hidden or deactivated is dropped for viewers who aren't IV admins, as comments already do. A person whose account was deleted shows as "A former member".

The source keys are stored in members' dashboard configs (`IV_ACTIVITY_SOURCES` in `src/lib/iv/types.ts`): renaming one orphans saved choices.

## Server

`src/server/iv/activity.ts` reads each requested source with its own query, maps rows to `IVActivityItem`, drops what the viewer can't see, merges newest first and returns one page. `GET /api/iv/activity` (`activity-routes.ts`) takes:

| Parameter | Meaning                                                                     |
| --------- | --------------------------------------------------------------------------- |
| `sources` | comma-separated source keys; absent or empty = all. An unknown key is a 400 |
| `limit`   | 1 to 50, default 20                                                         |
| `before`  | the previous page's `nextCursor`                                            |

It returns `{ items, nextCursor }`; 403 for a signed-in viewer outside IV, 400 for a bad cursor.

**Ordering and paging.** Items sort by time, then by item id (`<source>:<row key>`), both descending. The cursor is the last item's time and id. Postgres stores microseconds and JavaScript dates hold milliseconds, so every source compares and returns `date_trunc('milliseconds', …)` and compares keys with `COLLATE "C"`; otherwise rows sharing a timestamp could repeat or be skipped across pages. Each source scans in chunks until it has `limit + 1` visible items or runs out, so rows the viewer can't see never shorten a page.

## Not in v1

- Offers and Needs: wishes, their comments and reactions live on `main`, not on `IV-setup`. They become a tenth source after the rebase.
- Search on the activity page.
- Grouping one person's many actions by day.
- Default sources per member type; today every source starts ticked.
- Public items for IS members outside IV.

Deletions leave no dated record, so removed items and deletions themselves never appear.
