# Product Requirements Document (PRD): Intentional Ventures (IV) Platform

**Document Version:** 2.0 (Engineering & AI Coding Agent Specification — Aligned with `is-app`)  
**Parent Ecosystem:** **The IS Web App** (`is-app`, deployed at `app.intentionalsociety.org` for **Intentional Society**)  
**Target Stack & Tooling:**

- **Frontend & Routing:** Next.js 16 (App Router, React 19), TanStack Query (`HydrationBoundary` SSR prefetch + optimistic mutations), Tailwind CSS v4 + `@base-ui/react` + shadcn theme tokens (`oklch()`).
- **API Layer:** Hono mounted at `src/app/api/[[...route]]/route.ts` (`src/server/api.ts`), consumed exclusively via the typed Hono RPC client (`apiClient` in Client Components, `serverApiClient` / `loadMe` in Server Components; enforced by Biome's `noRestrictedImports` rule barring `@/server/*` imports in UI code).
- **Database & Auth:** Supabase Auth (JWTs verified in Hono `requireAuth` middleware) + Supabase PostgreSQL accessed via **Drizzle ORM** (`src/server/schema.ts`, `drizzle-kit` SQL migrations using expand-contract via `npm run prod:db:expand`). Every `public` table calls `.enableRLS()` with **no policies** (Supabase Data API disabled); authorization and visibility rules live in Hono middleware and `src/server/*` modules.
- **Rich Text & Composable Pages:** JSONB section/widget array (`page_blocks`) pairing lazy-loaded `@mdxeditor/editor` (`<MarkdownEditor>`, `ssr: false`) + `react-markdown` (`<Markdown>` with `remark-gfm` and `remark-breaks`, no raw HTML / no `dangerouslySetInnerHTML`) for prose blocks with strongly typed React widget components.
- **Storage, Video & Graphs:** Private **Supabase Storage** buckets with batch-minted signed URLs (`createSignedUrls`, 5-day TTL pattern from `docs/design-profile-pictures.md`) for images and small artifacts; **Bunny Stream** (`docs/design-video.md`, `videos` table, TUS upload + signed playback tokens) for large meeting recordings; `@xyflow/react` + `d3-force` for relationship/entity graphs.
- **Tooling & QA:** Biome (`npm run lint`), TypeScript 6 (`npm run typecheck`), Vitest (`npm run test:functional`), Playwright (`npm run test:e2e`), `AGENTS.md` / `CLAUDE.md`, `npm run setup`, and worktree lanes (`npm run make_lane_inside_worktree`).

---

## 1. Executive Summary & Architectural Philosophy

### 1.1 Vision & Purpose

The **Intentional Ventures (IV) Platform** is a modular, collaborative workspace nested within **The IS Web App** (`is-app`). Using `is-app`'s vocabulary (`AGENTS.md`, `docs/design-programs.md`), **The IS Web App** is the product, **Intentional Society** is the organization, **members** are IS Web members generally, and **participants** ("IVers") are members with a current membership in the Intentional Ventures **program**.

The IV Platform enables participants to create and manage funding pools (**Funds**), coordinate collaborative initiatives (**Ventures & Projects**), host and transcribe community sessions (**Meetings & Shared Calendar**), exchange resources (**Offers & Needs**), and query a living repository of organizational knowledge (**Learning Commons**).

### 1.2 Core Engineering Principles

1. **Program Modularity via `programs` + `program_features`:** IV is not a standalone silo and does not add IV-specific membership columns to `profiles`. IV is modeled as a `programs` row in `is-app` (`programs` + `profile_programs` participants). Capabilities built for IV register in `src/lib/program-features.ts`, attach dynamically to programs via `program_features` (`program_id`, `feature_key`), and gate routes and server-rendered sections through `src/server/program-features.ts` (`getFeatureAccess` / `requireProgramFeature`) so other programs (e.g., _Limicon_, _School Food Ecosystem_) can enable or disable them per program.
2. **Polymorphic Program-Scoped Entity Architecture:** Rather than hardcoding isolated tables for `Funds` and `Ventures`, the system uses a unified, program-scoped polymorphic `iv_entities` table (`program_id` FK → `programs.id` with `ON DELETE CASCADE`) unifying `fund` and `venture` (plus optional `org` for external partner organizations — noting `is-app` has no separate `orgs` table today). Pages, widgets, memberships, comments, and mini-maps work uniformly across domain objects.
3. **Composable Section/Widget Engine + Guided Onboarding:** Per `docs/design-richtext.md`, `is-app` explicitly rejected BlockNote (due to MPL/GPL licensing, lossy markdown export, and JSON editor lock-in) in favor of Markdown persistence with `@mdxeditor/editor` and `react-markdown`. Every `iv_entities` page and custom Dashboard uses a structured `page_blocks` JSONB array combining **Markdown prose blocks** (authored via lazy-loaded `<MarkdownEditor>` and rendered via `<Markdown>`) with **typed React widget blocks**. Creating a new entity runs a **Guided Setup Wizard** that populates initial metadata and pre-configures default sections and widgets to prevent blank-page paralysis.
4. **Progressive Privacy & Server-Enforced Visibility:** Content supports explicit visibility tiers (`private`, `entity_members`, `program_participants`, `is_members`). Because Supabase's Data API is disabled and every `public` table uses `.enableRLS()` with zero policies as a deny-all backstop, all visibility and ACL checks are enforced deterministically in Hono middleware and `src/server/*` Drizzle query helpers. Logged-out visitors hit `is-app`'s sign-in gate on `/`, while `is_members` exposes overview content, published learnings, and public events to all signed-in IS Web members (an explicit public route can opt in later if unauthenticated access is needed).
5. **Dual-Layer Financial Ledger:** Financial tracking separates **Physical/Custodial Reality** (which actual bank account or fiscal sponsor holds the cash and which steward is responsible) from **Conceptual/Programmatic Allocations** (how funds are earmarked, granted, disbursed, or returned across budgets).

### 1.3 Shared IS Web ("Orange") vs. IV Feature ("Blue") Boundary

Per `iv-app/IV-app architecture diagram.png` and existing `is-app` specs, IV reuses or binds via adapters to shared IS Web capabilities instead of duplicating core tables:

| Capability                        | Shared IS Web ("Orange") Layer                                                                                                                | IV Feature ("Blue") Layer                                                                                                                                    |
| :-------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Accounts, Profiles & Programs** | `auth.users`, `profiles`, `programs`, `profile_programs`, `program_features` (`docs/design-programs.md`)                                      | IV is a `programs` row; `profile_programs.role` (`participant` / `admin`) + `iv_profile_extensions` store IV roles and dashboard widget config               |
| **Relationship Graph**            | `/myweb` 1–2 hop personal subgraph over `relations` (`docs/design-relations.md`, `@xyflow/react` + `d3-force`)                                | Optional IV participant filter on `/myweb` + `NetworkMiniMapWidget` for entity rosters                                                                       |
| **Offers & Needs (Wishes)**       | `/wishes` & Profile **Wishes** tab (`docs/spec-wishes.md`, #656)                                                                              | Adapter filters IS Web Wishes by active IV participants and surfaces them in `/iv/offers-needs` and the `/iv` dashboard widget                               |
| **Events & Calendaring**          | Program Events (RRULE series + materialized occurrences) & Google Calendar sync (`docs/design-events.md`, `docs/design-calendaring.md`)       | `iv_sessions.external_event_id` binds IV agendas, Miro links, collaborative minutes, and `iv_decisions` to IS Web Event occurrences                          |
| **Video Recordings**              | Bunny Stream `videos` pipeline (`docs/design-video.md`, TUS browser upload, signed HLS/embed tokens; avoids Supabase Storage 5 GB egress cap) | `iv_sessions` and `iv_documents` reference IS Web `videos` / playback URLs for long Zoom recordings; small artifacts/images stay in private Supabase Storage |

---

## 2. User Roles, Permissions & Authentication

Authentication is inherited from **The IS Web App** via Supabase Auth (`auth.users`) and verified in Hono `requireAuth` middleware. Authorization uses `is-app`'s `profiles`, `programs`, `profile_programs`, and `iv_entity_members` tables.

### 2.1 Role Hierarchy & Capabilities

| Role                                | Identification Mechanism                                                                                                                                                                        | Permissions & Capabilities                                                                                                                                                                                                                                                                                                                                                                                      |
| :---------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **IS Web Member (Non-Participant)** | Authenticated `profiles` user without an active `profile_programs` row (`left_at IS NULL`) for the IV program.                                                                                  | • View the IV program page (`/programs/[slug]`) and IV overview (`visibility = 'is_members'`).<br>• Read published stories/documents marked `is_members`.<br>• View public events and entity cards marked `visibility = 'is_members'`.                                                                                                                                                                          |
| **IV Participant ("IVer")**         | Active row in `profile_programs` for the IV program (`left_at IS NULL`; `assigned_at` records stable first-joined date).                                                                        | • Access `/iv` and all IV sub-pages, plus participant filtering on `/myweb`.<br>• Customize personal `/iv` Dashboard (`iv_profile_extensions.dashboard_config`) and view `/iv/at-a-glance`.<br>• Create new **Funds**, **Ventures**, **Meetings**, and **Offers/Needs** (via IS Web Wishes).<br>• Comment on proposals, upload artifacts, and search/query the **Learning Commons** (subject to document ACLs). |
| **Entity Host / Co-Host**           | Listed in `iv_entity_members` with `role IN ('owner', 'co_host')`.                                                                                                                              | • Full edit access to the entity's `page_blocks`, branding, cover image, metadata, and lifecycle stage.<br>• Manage entity membership, approve/reject join requests, and configure entity-level `visibility`.<br>• Record fund allocations/disbursements (for Fund Hosts).                                                                                                                                      |
| **Program Admin (`IV Admin`)**      | `profile_programs.role === 'admin'` on the IV program (additive column implementing `(Program) Admin` and resolving the planned per-program admin tier noted in `docs/feature-message-box.md`). | • Edit access across IV program pages, dashboards, and global entity widget templates (e.g., push a new `DecisionLogWidget` onto all `fund` pages).<br>• Manage IV participant roles, view **System-Level Decision Logs**, and administer the **Treasury Ledger** (`/iv/system`).                                                                                                                               |
| **Platform Admin**                  | `profiles.is_admin === true`.                                                                                                                                                                   | • Full platform administration under `/admin` (program creation, attaching `program_features`, member management, moderation). Respects `E2E_ADMIN_READS` caps in e2e environments.                                                                                                                                                                                                                             |

---

## 3. Data Model & Polymorphic Drizzle Schema

All tables follow `is-app` Drizzle/Postgres conventions (`src/server/schema.ts`): `snake_case` SQL identifiers, `uuid` primary keys, `timestamptz` UTC timestamps (`timestamp(..., { withTimezone: true })`), `text` columns with SQL `check(...)` constraints (avoiding rigid Postgres `CREATE TYPE` enums to keep expand-contract migrations via `npm run prod:db:expand` frictionless), `.enableRLS()` with no policies, and foreign keys to `profiles.id` and `programs.id`.

### 3.1 Existing `is-app` Foundation (Reused + Minimal Additive Extensions)

- **`profiles`** _(existing)_: `id` (PK, FK → `auth.users.id`), `display_name`, `slug`, `bio`, `keywords`, `location`, `referred_by`, `avatar_url` (Supabase Storage object path), `is_admin`, `hidden`, `deactivated_at`, `created_at`, `updated_at`. Email stays in `auth.users`. No IV-specific columns are added here.
- **`programs`** _(existing)_: `id`, `slug` (e.g., `'intentional-ventures'`), `name`, `blurb`, `description` (markdown), `archived_at`, `signups_open`, `buttondown_tag`, `created_at`.
- **`program_features`** _(existing)_: Composite PK `(program_id, feature_key)`, `attached_at`. Attaches modular features (`iv-entities`, `iv-meetings`, `iv-commons`, `iv-treasury`, `offers-needs`, etc.) to IV and any other participating program.
- **`profile_programs`** _(existing + 1 additive column)_:
  - Existing: `profile_id` (FK → `profiles.id` cascade), `program_id` (FK → `programs.id` cascade), `assigned_at`, `left_at` (NULL = currently active).
  - **Additive column:** `role` (`text`, `NOT NULL`, default `'participant'`, check `role IN ('participant', 'admin')`). Enables Program Admins per program.
- **`iv_profile_extensions`** _(new; mirrors `iv_profile_extensions` in the architecture diagram without modifying `profiles`)_:
  - `profile_id`: UUID (FK → `profiles.id` cascade)
  - `program_id`: UUID (FK → `programs.id` cascade)
  - Composite PK `(profile_id, program_id)`
  - `dashboard_config`: JSONB (user's customized `/iv` dashboard layout and widget preferences)
  - `updated_at`: `timestamptz`

### 3.2 IV & Modular Program Tables

Per `docs/design-programs.md`, program-feature tables are prefixed with the feature key (`iv_`) and carry `program_id` → `programs.id` (`ON DELETE CASCADE`).

#### `iv_entities` (Polymorphic Core for `'fund'`, `'venture'`, `'org'`)

- `id`: UUID (PK)
- `program_id`: UUID (FK → `programs.id`, `onDelete: "cascade"`, indexed)
- `entity_type`: `text` (`check: entity_type IN ('fund', 'venture', 'org')`) — _Note: `org` represents external partner organizations referenced by a venture or fund; `is-app` has no separate `orgs` table._
- `slug`: `text` (unique per `(program_id, slug)`, URL-safe)
- `title`: `text`
- `subtitle`: `text` (short thesis or summary)
- `cover_image_path`: `text` (nullable Supabase Storage object path signed on read)
- `theme_color`: `text` (nullable hex code)
- `stage`: `text` (`check: stage IN ('idea', 'proposal', 'active', 'closed')`)
- `affiliation`: `text` (`check: affiliation IN ('internal', 'external_peripheral')`)
  - _Rule:_ `'internal'` applies to initiatives funded by IV or actively involving multiple IV participants. `'external_peripheral'` applies to a participant's external project connected to IV solely through that individual.
- `visibility`: `text` (`check: visibility IN ('private', 'entity_members', 'program_participants', 'is_members')`)
- `page_blocks`: JSONB (ordered array of typed `PageBlock` sections & embedded widget configurations; see Section 5.1)
- `metadata`: JSONB (type-specific attributes; monetary values stored as integer cents or decimal strings)
- `created_by`: UUID (FK → `profiles.id`)
- `created_at` / `updated_at` / `archived_at`: `timestamptz`

**Type-Specific `metadata` Schemas:**

- **When `entity_type === 'fund'`:**
  - `currency`: `string` (default `'USD'`)
  - `total_committed_cents`: `number`
  - `total_allocated_cents`: `number`
  - `total_disbursed_cents`: `number`
  - `application_link`: `string | null`
  - `application_instructions`: `string | null` (markdown)
- **When `entity_type === 'venture'`:**
  - `funding_goal_cents`: `number | null`
  - `current_funding_received_cents`: `number`
  - `revenue_generating`: `boolean`
  - `external_links`: `Array<{ label: string; url: string }>`

#### `iv_entity_versions` (Version History Snapshots)

- `id`: UUID (PK)
- `entity_id`: UUID (FK → `iv_entities.id`, `onDelete: "cascade"`, indexed with `created_at`)
- `page_blocks`: JSONB (snapshot of `iv_entities.page_blocks`)
- `edited_by`: UUID (FK → `profiles.id`, `onDelete: "set null"`)
- `created_at`: `timestamptz`

#### `iv_entity_members` (Join Table)

- `entity_id`: UUID (FK → `iv_entities.id`, `onDelete: "cascade"`)
- `profile_id`: UUID (FK → `profiles.id`, `onDelete: "cascade"`)
- Composite PK `(entity_id, profile_id)`
- `role`: `text` (`check: role IN ('owner', 'co_host', 'member', 'contributor')`)
- `joined_at`: `timestamptz`

#### `iv_entity_relations` (Graph Edges between Entities)

- `id`: UUID (PK)
- `source_entity_id`: UUID (FK → `iv_entities.id`, `onDelete: "cascade"`)
- `target_entity_id`: UUID (FK → `iv_entities.id`, `onDelete: "cascade"`)
- `relation_type`: `text` (`check: relation_type IN ('funded_by', 'proposed_to', 'sub_project_of', 'partners_with')`)
- `amount_cents`: `bigint` (nullable; used for `funded_by` / `proposed_to`)
- `status`: `text` (`check: status IN ('pending', 'approved', 'active', 'completed', 'rejected')`)
- `created_at`: `timestamptz`

#### `iv_sessions` (Events & Sessions)

- `id`: UUID (PK)
- `program_id`: UUID (FK → `programs.id`, `onDelete: "cascade"`, indexed)
- `external_event_id`: UUID (nullable adapter reference to an IS Web Event occurrence from `docs/design-events.md` once shipped, so RRULE recurrence, RSVPs, and Google Calendar sync live in IS Web Events/Calendaring)
- `title`: `text`
- `description`: `text` (markdown)
- `recurrence_rule`: `text` (nullable iCal `RRULE` string when standalone prior to IS Web Events binding)
- `starts_at`: `timestamptz`
- `ends_at`: `timestamptz`
- `location_or_url`: `text` (Zoom/Meet link or physical address)
- `visibility`: `text` (`check: visibility IN ('private', 'program_participants', 'is_members')`)
- `miro_board_url`: `text` (nullable)
- `shared_notes_doc_url`: `text` (nullable)
- `shared_notes_markdown`: `text` (nullable in-app collaborative markdown notes)
- `recording_url`: `text` (nullable Bunny Stream video reference / playback URL per `docs/design-video.md`)
- `transcript_doc_id`: UUID (nullable FK → `iv_documents.id`, `onDelete: "set null"`)
- `host_id`: UUID (FK → `profiles.id`)
- `tagged_entity_ids`: `uuid[]` (links session to relevant Funds/Ventures)
- `created_at` / `updated_at`: `timestamptz`

#### `iv_decisions`

- `id`: UUID (PK)
- `program_id`: UUID (FK → `programs.id`, `onDelete: "cascade"`, indexed)
- `summary`: `text` (short headline of the decision)
- `rationale`: `text` (markdown context)
- `decided_at`: `timestamptz`
- `session_id`: UUID (nullable FK → `iv_sessions.id`, `onDelete: "set null"`)
- `tagged_entity_ids`: `uuid[]` (surfaces this decision on tagged Funds, Ventures, and System logs)
- `participant_ids`: `uuid[]` (participating `profiles.id` values)
- `created_by`: UUID (FK → `profiles.id`)
- `created_at`: `timestamptz`

#### `iv_documents` (Learning Commons Artifacts & Transcripts)

- `id`: UUID (PK)
- `program_id`: UUID (FK → `programs.id`, `onDelete: "cascade"`, indexed)
- `title`: `text`
- `doc_type`: `text` (`check: doc_type IN ('meeting_transcript', 'meeting_summary', 'pitch_deck', 'article_link', 'uploaded_file', 'note')`)
- `markdown_content`: `text` (canonical `.md` representation for full-text & vector/LLM querying)
- `external_url`: `text` (nullable; e.g., Google Doc, Word doc, blog post, or Bunny Stream video link)
- `storage_path`: `text` (nullable private Supabase Storage object path for non-video artifacts/PDFs, batch-signed on read via `createSignedUrls`)
- `visibility`: `text` (`check: visibility IN ('private', 'entity_restricted', 'program_participants', 'is_members')`)
- `allowed_entity_ids`: `uuid[]` (when `visibility === 'entity_restricted'`, restricts access to members of these Funds/Ventures)
- `tagged_entity_ids`: `uuid[]`
- `session_id`: UUID (nullable FK → `iv_sessions.id`, `onDelete: "set null"`)
- `uploaded_by`: UUID (FK → `profiles.id`)
- `created_at` / `updated_at`: `timestamptz`

#### `iv_transactions` (Dual-Layer Ledger)

- `id`: UUID (PK)
- `program_id`: UUID (FK → `programs.id`, `onDelete: "cascade"`, indexed)
- `transaction_type`: `text` (`check: transaction_type IN ('inflow_donation', 'conceptual_allocation', 'disbursement', 'return_unspent', 'physical_transfer')`)
- `is_physical_movement`: `boolean` (`true` = actual bank movement; `false` = conceptual budget/ledger earmark)
- `amount_cents`: `bigint` (exact integer minor units)
- `currency`: `text` (default `'USD'`)
- `custodial_account_label`: `text` (e.g., `"Relational Dojo Fiscal Sponsor"`, `"Danielle Personal Holding"`, `"IV Main Checking"`)
- `steward_profile_id`: UUID (FK → `profiles.id`)
- `source_profile_id`: UUID (nullable FK → `profiles.id`; donor)
- `source_entity_id`: UUID (nullable FK → `iv_entities.id`; e.g., Treasury or Fund)
- `target_entity_id`: UUID (nullable FK → `iv_entities.id`; e.g., Fund or Venture)
- `notes`: `text` (markdown)
- `occurred_at`: `timestamptz`
- `created_at`: `timestamptz`

#### Offers & Needs / Wishes (Adapter to IS Web Wishes — `docs/spec-wishes.md`, #656)

- Core IS Web is building `/wishes` and the Profile **Wishes** tab (`docs/spec-wishes.md`). Rather than creating a duplicate `offers_needs` table, IV binds via an adapter (`WishesAdapter`) that queries IS Web Wishes filtered by active IV program participants (`profile_programs`), optionally tagged to IV entities.

#### Comments (shared IS Web `comments` table)

- IV has no comments table of its own. Comments live in IS Web's polymorphic `comments` table, which Wishes also uses:
- `id`: UUID (PK)
- `commentable_type`: `text`, the target's table: `iv_entities`, `iv_sessions`, `iv_documents` or `iv_decisions`
- `commentable_id`: UUID of the target row (no FK, as in any polymorphic join)
- `parent_comment_id`: UUID (nullable self-FK for threaded replies; deleting a comment deletes its replies)
- `author_id`: UUID (FK → `profiles.id`, `onDelete: "cascade"`)
- `body`: `text` (markdown)
- `created_at`: `timestamptz`
- A comment belongs to the IV program through its target. Deleting one removes it, as on Wishes.

---

## 4. Navigation & Core Platform Views

### 4.1 `is-app` Navigation & Card-Hub Pattern

Rather than introducing a separate 9-item sidebar rail or portal switcher bar, the IV Platform adopts `is-app`'s existing minimal chrome:

- **Global Chrome (`SiteHeader` & `PageHeader`):** Preserves `src/components/site-header.tsx` (top-left Home icon, top-right `MenuSheet` drawer) and `src/components/page-header.tsx` breadcrumb navigation (`navigation-history.tsx`).
- **Entry Points from IS Web:**
  1. **"Your programs" section on `/` (`src/app/page.tsx`):** Surfaces an **Intentional Ventures** card for active IV participants (fed from `GET /me`, per `docs/design-programs.md`).
  2. **`MenuSheet` link (`/iv`)** and **`/programs/[slug]`** (shows program description, join/leave controls, participant roster, and program-feature summary cards linking into `/iv`).
- **`/iv` Hub & Sub-Navigation (extending `src/app/iv/page.tsx`):**
  - `/iv` renders the **Personal IV Dashboard** (card-grid hub + customizable widget blocks) for active IV participants, and renders the **IV Overview** (`visibility = 'is_members'`, with a link to `/programs/intentional-ventures` to join) for non-participant IS Web members.
  - Sub-views live at App Router routes under `/iv/*`, navigated via `is-app` cards, `PageHeader` breadcrumbs, and shared sub-navigation tabs (`src/components/tabs.tsx`):
    - `/iv` — Overview / Personal Dashboard
    - `/iv/at-a-glance` — IV At-a-Glance Metrics & Circle-Packing Map
    - `/iv/funds` & `/iv/funds/[slug]` — Funds Directory & Fund Detail
    - `/iv/ventures` & `/iv/ventures/[slug]` — Ventures & Projects Directory & Detail
    - `/iv/meetings` & `/iv/meetings/[id]` — Shared Calendar, Session Detail & Decision Logs
    - `/iv/commons` — Learning Commons Search, Upload & AI Query Interface
    - `/iv/offers-needs` — Offers & Needs Feed (paired with an Offers & Needs tab on `/members/[id]` and `/me`)
    - `/iv/system` — Treasury Dual-Layer Ledger, System Decision Log & Program Admin tools

### 4.2 View Specifications

#### A. IV Overview (`visibility = 'is_members'`)

- Accessible to signed-in IS Web members even if they are not yet IV participants.
- Contains an overview of what Intentional Ventures is, featured learnings published from the Learning Commons (`visibility = 'is_members'`), upcoming public events, and a direct link to `/programs/intentional-ventures`.

#### B. Personal User Dashboard (`/iv`)

- Default landing view for active IV participants (extending the existing `src/app/iv/page.tsx` card-grid shell).
- Combines `is-app` card sections (`Funds`, `Ventures`, `Meetings`, `Learning Commons`, `Offers & Needs`, `At-a-Glance`, `IV System`) with user-configurable widget blocks persisted in `iv_profile_extensions.dashboard_config` (e.g., _My Ventures_, _My Funds_, _Upcoming Meetings_, _Recent Decisions_, _Offers & Needs Thumbnail_, _IV At-a-Glance Summary_).

#### C. IV "At-a-Glance" & System Analytics View (`/iv/at-a-glance`)

- Designed for quarterly reviews and async catch-ups.
- **Key Metrics Cards:**
  - Total active IVers (`COUNT` of active `profile_programs` rows where `left_at IS NULL` for IV).
  - Total Funds committed, allocated, and disbursed.
  - Venture breakdown by stage & affiliation (e.g., _"50 connected projects, 12 internal active ventures, 5 ventures seeking funding for >1 year"_).
- **Interactive Drill-Downs:** Clicking any metric filters the underlying list or opens deeper engagement analytics (recent updates, logged decisions).
- **Circle Packing / Bubble Map Visualization:** Interactive SVG/Canvas visualization rendering Funds, Ventures, and Working Groups as circles dynamically sized by participant count, showing member overlap.

#### D. Relationship Web Integration (`/myweb` & Entity Mini-Maps)

- Preserves `is-app`'s Relationship Web architecture (`docs/design-relations.md`): `/myweb` intentionally centers on each member's **1–2 hop personal subgraph** (`@xyflow/react` + `d3-force` over 1–4 directed `relations`, with no global "god-view").
- **IV Overlay on `/myweb`:** Adds an optional program participant filter (e.g., `"All IS Web"` vs. `"Intentional Ventures participants"`) to highlight fellow IVers in the user's personal web.
- **Entity Mini-Maps:** `NetworkMiniMapWidget` reuses `@xyflow/react` + `d3-force` (and patterns from `src/server/relations-mini-map.ts`) to render a localized node graph of people and linked entities connected to a specific Fund or Venture.

---

## 5. Detailed Functional Specifications by Domain

### 5.1 Composable Section & Widget Engine (Markdown + Typed Widgets)

Every `iv_entities` record (`fund`, `venture`, `org`) and custom `Dashboard` renders from an ordered `page_blocks` JSONB array (`PageBlock[]`):

- **Content & Layout Blocks (Markdown-backed):**
  - `markdown`: Prose section authored with `is-app`'s lazy-loaded `<MarkdownEditor>` (`@mdxeditor/editor`, `ssr: false`) and rendered with `<Markdown>` (`react-markdown` + `remark-gfm` + `remark-breaks`, zero raw HTML / no `dangerouslySetInnerHTML`, matching `docs/design-richtext.md`).
  - `two_column`: Side-by-side layout holding nested content/widget blocks.
  - `callout`: Highlighted markdown callout box.
  - `image_grid`: Private Supabase Storage image gallery (batch-signed URLs via `createSignedUrls`).
  - `link_list`: Structured external links list (`{ label, url, description }`).
- **Command Menu (`cmdk`):** Clicking **"+ Add section or widget"** (or typing `/` between blocks in edit mode) opens a searchable `cmdk` palette (`src/components/ui/command.tsx`, already installed) to insert prose sections or interactive widgets.
- **Available Interactive Widgets (Standard `WidgetProps` interface):**
  1. `MembersWidget`: Displays hosts, co-hosts, and participants with `<Avatar>` and role badges.
  2. `FinancialSummaryWidget`: Displays Fund balance (Committed, Allocated, Disbursed, Remaining) with progress bars.
  3. `LinkedProjectsWidget`: Renders interactive cards for Ventures funded by or proposed to a Fund (clickable `<Link>` navigation to `/iv/ventures/[slug]`).
  4. `DecisionLogWidget`: Queries `iv_decisions` where `entity_id = ANY(tagged_entity_ids)`. Allows adding new decisions inline.
  5. `KanbanBoardWidget`: Lightweight status board (`To Do`, `In Progress`, `Done`) for entity task tracking.
  6. `MeetingsWidget`: Displays upcoming and past `iv_sessions` tagged with the entity, using `<LocalTime>` for viewer timezone rendering and linking to recordings/transcripts.
  7. `NetworkMiniMapWidget`: Renders a localized `@xyflow/react` + `d3-force` node graph of people connected to this entity.
  8. `PollOrFormWidget`: Embeds quick polls or structured intake forms (e.g., _"Apply to this Fund"_).
- **Version History:** Saving `page_blocks` writes a snapshot row to `iv_entity_versions` so hosts and Program Admins can view and restore previous versions.
- **Program Admin Global Widget Injection:** Program Admins can append or inject a standardized widget (e.g., a new `DecisionLogWidget`) across all entities of type `fund` or `venture` while preserving custom block layouts.

### 5.2 Funds Domain (`/iv/funds`)

- **Directory View:** Filterable by `stage` (`idea`, `proposal`, `active`, `closed`). Displays cards with fund title, host avatars, remaining balance, and funded project count.
- **Guided Creation Wizard (`Create New Fund`):**
  1. Dialog collects: _Fund Name_, _Investment Thesis / Subtitle_, _Initial Stage_, _Co-Hosts_, and _Desired Widgets_ (e.g., Kanban, Linked Projects, Application Form).
  2. Hono API creates the `iv_entities` row (`entity_type = 'fund'`), assigns creator in `iv_entity_members` (`role = 'owner'`), and generates a pre-populated `page_blocks` layout.
- **Application & Comment Flow:** Non-host IVers can comment on a Fund page (shared `comments`) to ask questions or submit a proposal linking their Venture (`iv_entity_relations` with `relation_type = 'proposed_to'`).

### 5.3 Ventures & Projects Domain (`/iv/ventures`)

- **Directory View:**
  - **Primary Sort/Grouping:** `internal` ventures appear at the top; `external_peripheral` projects appear in a collapsible secondary section or lower sort tier so the directory isn't overwhelmed when 100+ personal projects exist.
  - **Filters:** Stage (`idea`, `proposal`, `active`, `closed`), Affiliation (`internal`, `external_peripheral`), Seeking Funding (`stage === 'proposal'`), and Tag.
- **Venture Detail Page (`/iv/ventures/[slug]`):** Supports full `page_blocks` customization, member roster management, nested meeting transcripts, and funding status badges.

### 5.4 Meetings, Shared Calendar & Decision Logs (`/iv/meetings`)

- **Shared Calendar & IS Web Events Binding (`docs/design-events.md`, `docs/design-calendaring.md`):** Unified monthly/weekly/list calendar displaying all IV sessions (`iv_sessions`), rendering times via `is-app`'s `<LocalTime>` component (UTC in DB, viewer locale/timezone on client). Recurring `RRULE` series, RSVPs, and Google Calendar invites belong to IS Web's Events & Calendaring layer; `iv_sessions.external_event_id` binds IV's agenda, Miro links, collaborative notes, and decisions to an IS Web Event occurrence once shipped.
  - Session creation supports single events or recurring series (`recurrence_rule`), location/video link, Miro board URL, shared notes doc URL, and visibility (`private`, `program_participants`, `is_members`).
  - Sessions can tag one or more `Funds` or `Ventures` (`tagged_entity_ids`).
- **Session Detail & Post-Meeting Pipeline (`/iv/meetings/[id]`):**
  - Displays live collaboration links (Miro, Shared Notes) alongside an inline collaborative `<MarkdownEditor>` notes section.
  - **Decision Log Entry:** Dedicated UI section to log decisions made during the session (`iv_decisions`) and tag them to specific Funds/Ventures. Tagged decisions automatically surface in `DecisionLogWidget` on those entity pages.
  - **Automated Transcript & Video Pipeline:** Large Zoom video recordings use IS Web's **Bunny Stream** `videos` pipeline (`docs/design-video.md` — direct browser TUS upload and expiring signed embed/HLS tokens, avoiding Supabase Storage's 5 GB free egress quota). Transcripts and AI summaries are saved as `.md` into `iv_documents` (**Learning Commons**) and linked via `transcript_doc_id`.

### 5.5 Learning Commons (`/iv/commons`)

- **Storage Backend:** Canonical `.md` content lives in `iv_documents.markdown_content`. Small non-video artifacts (PDF, PPTX, DOCX, images) live in a private **Supabase Storage** bucket (`storage_path`) served via batch-minted signed URLs (`createSignedUrls`, mirroring `docs/design-profile-pictures.md`), while long video recordings link to IS Web's **Bunny Stream** `videos` pipeline (`docs/design-video.md`). Optional export/sync to GitHub or Google Drive can layer on top.
- **Ingestion Channels:**
  1. **Automated:** Meeting recordings/transcripts and AI summaries.
  2. **Manual Artifact Upload (`Upload Artifact`):** Users upload pitch decks/documents (converted or summarized to Markdown + original file attachment in Supabase Storage) or paste external URLs (blog posts, Google Docs, Bunny Stream video links) tagged to specific Ventures/Funds.
- **Search & AI Query Interface:**
  - Full-text keyword search and metadata filtering (`doc_type`, `tagged_entity_id`, `uploaded_by`, `date_range`).
  - **Natural Language Q&A (RAG):** A query bar allowing IVers to ask questions across all accessible `.md` transcripts and artifacts (e.g., _"What decisions did the Story Fund make last month regarding media projects?"_), returning cited answers with `<Link>` references to source documents.
- **Server-Enforced Visibility & ACLs:** Search and RAG retrieval endpoints execute in Hono server routes, filtering `iv_documents.visibility` and `allowed_entity_ids` against the caller's active `profile_programs` and `iv_entity_members` rows so restricted documents never leak.

### 5.6 Offers & Needs / Wishes (`/iv/offers-needs` & Profiles)

- **Shared IS Web Wishes Integration (`docs/spec-wishes.md`, #656):** Core IS Web is building `/wishes` and the Profile **Wishes** tab on `/members/[id]` and `/me`. Rather than duplicating wishes tables, IV binds to IS Web Wishes via a typed adapter (`WishesAdapter`) filtered to active IV program participants.
- **IV Feed & Dashboard Widget:** `/iv/offers-needs` surfaces active Wishes/Offers from IV participants (with deep links to `/wishes` and member profiles) alongside a compact thumbnail widget on `/iv`.

### 5.7 Financial & Treasury Tracking (`/iv/system`)

- Replaces multi-column spreadsheets with a structured **Dual-Layer Ledger** (`iv_transactions`):
  - **Layer 1 — Physical Custody:** Tracks which real-world bank account or fiscal sponsor (e.g., _Relational Dojo_) holds funds (`custodial_account_label`) and which steward (`steward_profile_id`) is responsible.
  - **Layer 2 — Conceptual Allocation & Flow:** Visualizes flows from `inflow_donation` → `General IV Treasury` → `Specific Funds` → `Venture Disbursements` (and `return_unspent`).
- **Visual Flow Breakdown:** Displays interactive progress bars/Sankey flows showing percentages of each Fund that are _Unallocated_, _Allocated_, _Disbursed/Spent_, and _Returned_.
- **Ledger Entry UI & Transaction Safety:** Program Admins and Fund Stewards can log inflows, conceptual earmarks, and physical bank transfers (`is_physical_movement`). Any multi-statement balance/transaction update must follow `docs/strategy-db-transactions.md` so queries survive Supabase's transaction pooler.

---

## 6. Non-Functional Requirements & Developer Workflow

### 6.1 `is-app` Collaborative Development Workflow

To support a distributed team of experienced engineers (`James`, `Narayan`, `Victor`) and newer builders (`Mariah`, `Benya`, `Daryl`):

- **Repo & Local Setup:** Follow `AGENTS.md` / `CLAUDE.md`: `npm run setup`, `npm run dev` (starts local Docker Supabase + Next.js), and `npm run make_lane_inside_worktree` for isolated parallel worktree lanes (`docs/strategy-worktree-lanes.md`).
- **API & Boundary Enforcement:** UI code (`src/app/**`, `src/components/**`) must communicate exclusively through `apiClient` / `serverApiClient` (`Hono RPC`) + TanStack Query (`HydrationBoundary` SSR prefetch). Direct `@/server/*` imports from client/app pages are blocked by Biome's `noRestrictedImports` rule.
- **UI & Accessibility Conventions (`docs/strategy-ui.md`):**
  - Use `ConfirmButton` (`src/components/confirm-button.tsx`) and `UndoNotices` (`src/components/undo-notices.tsx`) for destructive/archive actions.
  - Navigation uses real `<a>` / `<Link>` (or `<Button render={<Link ... />} />`), never `<button onClick={() => router.push(...)}>`.
  - All timestamps display via `<LocalTime>` (`src/components/local-time.tsx`) to avoid SSR hydration mismatches.
- **Modular Widget Contribution Pattern:** Each widget (e.g., `DecisionLogWidget`, `FinancialSummaryWidget`, `OffersNeedsWidget`) is a self-contained React component conforming to a standard `WidgetProps` interface (`{ entityId, config, isEditing, onConfigChange }`), fetching via `apiClient`, so contributors can build and test widgets independently with `npm test` (Biome lint, `tsc --noEmit`, Vitest, Playwright).
- **Feature Lifecycle:** Features move through `docs/strategy-feature-development.md` (Ideation → Definition → `docs/spec-<feature>.md` → Implementation PR → Acceptance & Deployment).

### 6.2 Security, Privacy & Exportability

- **Zero-Policy RLS + Hono AuthZ:** Every new Drizzle table calls `.enableRLS()` with no policies; Hono `requireAuth`, `requireProgramFeature`, and server query helpers enforce `visibility` and `iv_entity_members` / `profile_programs` checks.
- **Markdown XSS Safety:** All prose renders through `<Markdown>` (`react-markdown` without `rehype-raw`), preventing stored XSS with no `dangerouslySetInnerHTML`.
- **Exportability:** Users and Program Admins can download any Learning Commons document or transcript as `.md`, and export `iv_transactions` ledgers as `.csv`.

---

## 7. Phased Implementation Roadmap

### Phase 1: Program Foundation, Polymorphic Entities & Composable Pages

- Add `role` to `profile_programs` (for Program Admins) and create `iv_profile_extensions`, `iv_entities` (`fund`, `venture`, `org`), `iv_entity_versions`, `iv_entity_members`, and `iv_entity_relations` via Drizzle expand-contract migrations.
- Seed the `intentional-ventures` program and attach IV `program_features` keys in `src/lib/program-features.ts`.
- Surface IV in `/` ("Your programs"), `/programs/[slug]`, and extend `src/app/iv/page.tsx` into the Personal Dashboard / IV Overview hub, plus `/iv/funds` and `/iv/ventures` routes.
- Build the `PageBlock` engine combining `<MarkdownEditor>` / `<Markdown>` prose sections, `cmdk` block palette, typed React widgets, and the Guided Creation Wizard.

### Phase 2: Meetings, Decision Logs & Wishes Adapter

- Build `iv_sessions` and `iv_decisions` tables, threaded comments on the shared `comments` table, and Hono API routes behind `requireProgramFeature`.
- Implement `/iv/meetings` (shared calendar with `<LocalTime>`, recurrence, `program_participants` / `is_members` visibility, and `external_event_id` hook to IS Web Events per `docs/design-events.md` & `docs/design-calendaring.md`) and `/iv/meetings/[id]` session detail with inline Decision Log tagging and `DecisionLogWidget`.
- Bind `/iv/offers-needs` and the `/iv` Dashboard thumbnail widget to IS Web Wishes (`docs/spec-wishes.md`, #656) via `WishesAdapter`.

### Phase 3: Learning Commons & Automated Pipelines

- Build `iv_documents` with private Supabase Storage uploads (`createSignedUrls` batch signing for artifacts/PDFs), Bunny Stream integration for large video recordings (`docs/design-video.md`), manual **Upload Artifact** flows, and `entity_restricted` ACL enforcement.
- Implement automated post-meeting transcript/summary ingestion linked to `iv_sessions.transcript_doc_id`.
- Add full-text search and server-ACL-filtered RAG Q&A on `/iv/commons`.

### Phase 4: Treasury Ledger & Visualizations

- Build the **Dual-Layer Financial Ledger** (`iv_transactions`) and `/iv/system` views (`Inflow` → `Treasury` → `Fund` → `Venture`, adhering to `docs/strategy-db-transactions.md`).
- Implement `/iv/at-a-glance` analytics, the circle-packing participation visualization, and the IV participant filter overlay on `/myweb` alongside `NetworkMiniMapWidget`.
