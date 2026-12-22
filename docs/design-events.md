# Design — Events

Status: **draft**, started 2026-09-26. The `events` and `event_invitees` tables exist (`src/server/schema.ts`); no API or UI yet. Recurrence and RSVPs are design only. Author: collaborative interview between James and Claude.

## Purpose

Programs meet, and the IS Web hosts events beyond any one program. This document describes how the app models events — what an event is, who it invites, who can see it, how recurring events might be represented, and how schedules change. Getting events onto invitees' calendars is a separate concern, covered in [design-calendaring.md](design-calendaring.md).

## Events

An event is one entry on the calendar, stored as one row in `events`. It carries:

- **program** (optional) — the program that owns the event. Owning an event invites no one; [invitees](#invitees) do. A program that owns events cannot be deleted; it is archived instead, keeping its events as history.
- **title** and **description** (markdown)
- **start** and **end**, as absolute timestamps; the end must be after the start
- **time zone** — the IANA zone name the organizer scheduled in (e.g. `America/Los_Angeles`). It records the wall-clock time the organizer meant, so a reschedule or a change to a zone's daylight-saving rules can recompute the timestamps. The app validates the name.
- **location** — a place or a video-call URL, in one field
- **status** and **visibility**, below
- **created by**, and created/updated timestamps

### Event content

Every event includes a link to the app and/or contact info for its organizers. Calendar invites come from an unmonitored address, so the event itself tells invitees where to go with questions.

### Status

- **draft** — the default. Calendar sync never touches a draft.
- **published** — live: visible according to its visibility, and on invitees' calendars.
- **cancelled** — the row stays so calendar sync can send the cancellation.

Whether an event has happened is derived from its end time; nobody marks it. A draft that is no longer wanted is deleted, since it never sent invites. A published event cannot go back to draft, because its invites are already out. The API enforces these transitions.

### Visibility

`visible_to` access keys are replacing these tiers ([design-access-control.md](design-access-control.md#events)); `visibility` stays until a contract migration drops it. Each tier includes the one before:

- **invitees** — people on the event's invitee list
- **program** — plus the owning program's current participants. Requires a program.
- **web** — every IS Web member
- **public** — the same as web inside the app; marks that people outside the IS Web were invited by other means

Every event states its visibility; there is no default.

## Invitees

`event_invitees` lists who an event invites. Each row names exactly one of:

- **a profile** — that member
- **a program** — that program's current participants (`profile_programs.left_at IS NULL`). The list stores the program, not its members, so someone who joins the program later is invited too, and someone who leaves drops off.

A person invited both directly and through a program is one attendee; removing the direct row leaves the program invite in place. A program event reaches its participants through an invitee row for that program, which the app adds when it creates the event. An event can invite several programs.

## Recurrence

Undecided. Programs run **time-bounded series** — e.g. weekly for 3 months — with occasional irregularities: an event moved, an event skipped, an extra event added. Each event in a series is its own row, and an extra one is just another event outside the series. Whether a series is materialized as a full set of event rows, and how those rows tie back to the series, is open.

One candidate, materializing the whole series:

- A series carries the start of its first event, its duration, its time zone, and a recurrence rule in iCalendar RRULE form with a required end (`UNTIL` or `COUNT`), e.g. `FREQ=WEEKLY;BYDAY=TU;UNTIL=20261222T235959Z`. The time zone keeps "Tuesdays 6pm Pacific" at 6pm Pacific across daylight-saving changes.
- Every event in the series becomes a row when the series is created (a bounded series is small — ~13 rows for weekly over 3 months). Each row also stores its **original start**, the time the rule generated, which identifies the event even after it moves.
- Moving one event edits its start and end; skipping one cancels it; extending or shortening the series changes the rule's end, then adds or cancels the affected rows.

## RSVPs

An RSVP records one invitee's response to one event. Responses come from two places, each stored in its own field with its own timestamp:

- **Calendar response** — from the invitee's calendar invite, written only by the [calendaring layer](design-calendaring.md#collecting-rsvps).
- **App response** — from the invitee RSVPing in the app, written only by the app.

Each is yes, no, or maybe. The app displays the app response when present, else the calendar response. An app response stays in the app: the invitee's own calendar keeps showing whatever they answered there.

Many invitees never respond, so a missing RSVP means "no response."

## Open questions

- Who creates and edits events: admins only, or program leads.
- Capacity limits.
- Excluding one person from a program-level invite, and the per-program opt-out from calendar invites ([Calendar email](design-calendaring.md#calendar-email)).
- Whether a public event's location (often a video link) is shown to everyone who can see the event, or only to invitees.
- For recurrence: editing a series' rule (e.g. moving every event in a series from Tuesday to Wednesday) — what happens to events edited individually.
