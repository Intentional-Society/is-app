# Product Requirements Document (PRD): Intentional Ventures (IV) Platform

**Document Version:** 2.0 (Engineering & AI Coding Agent Specification)  
**Parent Ecosystem:** Intentional Society Web (`IS Web` / `IS App`)  
**Target Stack & Tooling:** TypeScript/React (Next.js or SPA), Polymorphic Relational Database (PostgreSQL / Supabase / Prisma), Markdown Storage (GitHub / Database / Google Drive API), Block-Based Page Editor (NoteBlock / BlockNote-style JSON block engine), AI-Assisted Development (`Claude Code` / `Antigravity` via standardized GitHub repo templates).

---

## 1. Executive Summary & Architectural Philosophy

### 1.1 Vision & Purpose

The **Intentional Ventures (IV) Platform** is a modular, collaborative web application nested within the **IS Web** ecosystem. It enables members of Intentional Ventures ("IVers") to create and manage funding pools (**Funds**), coordinate collaborative initiatives (**Ventures & Projects**), host and transcribe community sessions (**Meetings & Shared Calendar**), exchange resources (**Offers & Needs**), and query a living repository of organizational knowledge (**Learning Commons**).

### 1.2 Core Engineering Principles

1. **Nested Multi-Tenancy / Program Modularity:** IV is not a standalone silo. It sits inside **IS Web**, sharing authentication, user profiles, organizations, and the network graph. Features built for IV should be constructed as **generic, toggleable program modules** on the `IS App` roadmap so other programs (e.g., _Limicon_, _School Food Ecosystem_) can enable/disable them per program.
2. **Polymorphic Entity Architecture:** Rather than hardcoding rigid, isolated tables for `Funds`, `Ventures`, and `Orgs`, the system uses a unified polymorphic `Entity` model (or base table + extension metadata) so pages, widgets, permissions, comments, and network maps work uniformly across all domain objects.
3. **Composable Notion-Like Block Editor + Guided Onboarding:** Every Fund, Venture, and Dashboard page is powered by a block-based rich-text and widget editor (inspired by _NoteBlock_ / _Notion_). To prevent blank-page paralysis, creating a new entity runs a **Guided Setup Wizard** that populates initial metadata and pre-configures default widgets based on user answers.
4. **Progressive Privacy & Granular Visibility:** Content defaults to collaborative transparency within IV, while supporting explicit visibility tiers (`Private/Draft`, `Entity Members Only`, `IV Internal`, `Public to IS Web`).
5. **Dual-Layer Financial Ledger:** Financial tracking separates **Physical/Custodial Reality** (which actual bank account holds the cash and who stewards it) from **Conceptual/Programmatic Allocations** (how funds are earmarked, granted, spent, or returned across budgets).

---

## 2. User Roles, Permissions & Authentication

Authentication is inherited seamlessly via SSO/session pass-through from **IS Web**.

### 2.1 Role Hierarchy & Capabilities

| Role                      | Identification Mechanism                                              | Permissions & Capabilities                                                                                                                                                                                                                                                                                                                             |
| :------------------------ | :-------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **IS Web Public User**    | Authenticated `IS Web` user without `is_iv_member` flag.              | • View **IV Public Homepage** & published stories/learnings.<br>• View public events marked `visibility = IS_WEB_PUBLIC`.<br>• View public-facing entity cards if exposed to the IS Web directory.                                                                                                                                                     |
| **IV Member ("IVer")**    | `User.flags.is_iv_member === true` (checkbox/flag on IS Web profile). | • Access the **IV Portal** view & toggle IV filters on the IS Web Network Map.<br>• View customizable personal **IV Dashboard** & **IV At-a-Glance** metrics.<br>• Create new **Funds**, **Ventures**, **Meetings**, and **Offers/Needs**.<br>• Comment on proposals, upload artifacts, and query the **Learning Commons** (subject to document ACLs). |
| **Entity Host / Co-Host** | Listed in `EntityMember` with `role IN ('OWNER', 'CO_HOST')`.         | • Full edit access to the entity's block/widget layout, branding, cover photo, description, and lifecycle stage.<br>• Manage entity membership, approve/reject join requests, and configure entity-level privacy settings.<br>• Manage fund allocations/disbursements (for Fund Hosts).                                                                |
| **IV Admin**              | `User.roles` includes `IV_ADMIN`.                                     | • Global edit access across all IV pages, dashboards, and system settings.<br>• User management: grant/revoke IV membership, send invites, assign roles.<br>• Global widget injection (e.g., push a new widget template onto all Fund pages).<br>• View and manage **System-Level Decision Logs** and full **Treasury** ledgers.                       |

---

## 3. Data Model & Polymorphic Schema

To support cross-domain tagging, composable widgets, and future IS Web adoption, implement a polymorphic entity design.

### 3.1 Core Tables / Models

#### `User` (Inherited from IS Web + IV Extensions)

- `id`: UUID (PK)
- `email`: String (Unique)
- `name`: String
- `avatar_url`: String
- `bio`: Text
- `is_iv_member`: Boolean (Default: `false`)
- `iv_joined_at`: Timestamp (Nullable)
- `iv_role`: Enum (`MEMBER`, `ADMIN`)
- `dashboard_config`: JSONB (Stores user's customized dashboard layout & widget preferences)

#### `Entity` (Polymorphic Core for `FUND`, `VENTURE`, `ORG`)

- `id`: UUID (PK)
- `entity_type`: Enum (`FUND`, `VENTURE`, `ORG`) — _Note: An entity can also carry cross-reference tags if an IV Venture maps to an IS Web Org._
- `slug`: String (Unique, URL-safe)
- `title`: String
- `subtitle_or_thesis`: Text
- `cover_image_url`: String
- `theme_color`: String (Hex code)
- `stage`: Enum (`IDEA`, `PROPOSAL`, `ACTIVE`, `CLOSED`)
- `affiliation`: Enum (`INTERNAL_IV`, `EXTERNAL_PERIPHERAL`)
  - _Rule:_ `INTERNAL_IV` applies to projects funded by IV or actively involving multiple IVers. `EXTERNAL_PERIPHERAL` applies to a member's external project connected to IV solely through that individual.
- `visibility`: Enum (`PRIVATE`, `MEMBERS_ONLY`, `IV_INTERNAL`, `IS_WEB_PUBLIC`)
- `page_blocks`: JSONB (Ordered array of NoteBlock/rich-text blocks & embedded widget configurations)
- `metadata`: JSONB (Type-specific attributes; see below)
- `created_by`: UUID (FK $\rightarrow$ `User.id`)
- `created_at` / `updated_at`: Timestamps

**Type-Specific `metadata` Schemas:**

- **When `entity_type === 'FUND'`:**
  - `currency`: String (Default: `'USD'`)
  - `total_committed`: Decimal
  - `total_allocated`: Decimal
  - `total_disbursed`: Decimal
  - `application_link`: String (Optional external URL)
  - `application_instructions`: Text
- **When `entity_type === 'VENTURE'`:**
  - `funding_goal`: Decimal (Nullable)
  - `current_funding_received`: Decimal
  - `revenue_generating`: Boolean
  - `external_links`: Array of `{ label: string, url: string }`

#### `EntityMember` (Join Table)

- `id`: UUID (PK)
- `entity_id`: UUID (FK $\rightarrow$ `Entity.id`)
- `user_id`: UUID (FK $\rightarrow$ `User.id`)
- `role`: Enum (`OWNER`, `CO_HOST`, `MEMBER`, `CONTRIBUTOR`)
- `joined_at`: Timestamp

#### `EntityRelation` (Graph Edges between Entities)

- `id`: UUID (PK)
- `source_entity_id`: UUID (FK $\rightarrow$ `Entity.id`)
- `target_entity_id`: UUID (FK $\rightarrow$ `Entity.id`)
- `relation_type`: Enum (`FUNDED_BY`, `PROPOSED_TO`, `SUB_PROJECT_OF`, `PARTNERS_WITH`)
- `amount`: Decimal (Nullable; used for `FUNDED_BY` / `PROPOSED_TO`)
- `status`: Enum (`PENDING`, `APPROVED`, `ACTIVE`, `COMPLETED`, `REJECTED`)

#### `Meeting` (Events & Sessions)

- `id`: UUID (PK)
- `title`: String
- `description`: Text
- `recurrence_rule`: String (iCal RRULE format for series, Nullable for single events)
- `start_time`: Timestamp
- `end_time`: Timestamp
- `location_or_url`: String (Zoom/Meet link or physical address)
- `visibility`: Enum (`PRIVATE`, `IV_INTERNAL`, `IS_WEB_PUBLIC`)
- `miro_board_url`: String (Nullable)
- `shared_notes_doc_url`: String (Nullable)
- `shared_notes_blocks`: JSONB (In-app collaborative notes)
- `recording_url`: String (Nullable)
- `transcript_doc_id`: UUID (FK $\rightarrow$ `Document.id`, Nullable)
- `host_id`: UUID (FK $\rightarrow$ `User.id`)
- `tagged_entity_ids`: Array of UUIDs (Links meeting to relevant Funds/Ventures)

#### `DecisionLog`

- `id`: UUID (PK)
- `summary`: String (Short headline of the decision)
- `rationale`: Text (Detailed context)
- `decided_at`: Timestamp
- `meeting_id`: UUID (FK $\rightarrow$ `Meeting.id`, Nullable)
- `tagged_entity_ids`: Array of UUIDs (Surfaces this decision on all tagged Funds, Ventures, and System logs)
- `participants`: Array of UUIDs (FK $\rightarrow$ `User.id`)
- `created_by`: UUID (FK $\rightarrow$ `User.id`)

#### `Document` (Learning Commons Artifacts & Transcripts)

- `id`: UUID (PK)
- `title`: String
- `doc_type`: Enum (`MEETING_TRANSCRIPT`, `MEETING_SUMMARY`, `PITCH_DECK`, `ARTICLE_LINK`, `UPLOADED_FILE`, `NOTE`)
- `markdown_content`: Text (Canonical `.md` representation for full-text & vector/LLM querying)
- `external_url`: String (Nullable; e.g., Google Doc, Word doc, blog post)
- `file_storage_url`: String (Nullable; S3/Drive/GitHub path for downloadable files)
- `visibility`: Enum (`PRIVATE`, `ENTITY_RESTRICTED`, `IV_INTERNAL`, `IS_WEB_PUBLIC`)
- `allowed_entity_ids`: Array of UUIDs (When `visibility === 'ENTITY_RESTRICTED'`, restricts access to members of these Funds/Ventures)
- `tagged_entity_ids`: Array of UUIDs
- `meeting_id`: UUID (FK $\rightarrow$ `Meeting.id`, Nullable)
- `uploaded_by`: UUID (FK $\rightarrow$ `User.id`)
- `created_at`: Timestamp

#### `FinancialTransaction` (Dual-Layer Ledger)

- `id`: UUID (PK)
- `transaction_type`: Enum (`INFLOW_DONATION`, `CONCEPTUAL_ALLOCATION`, `DISBURSEMENT`, `RETURN_UNSPENT`, `PHYSICAL_TRANSFER`)
- `is_physical_movement`: Boolean (`true` = actual bank movement; `false` = conceptual budget/ledger earmark)
- `amount`: Decimal
- `currency`: String (Default: `'USD'`)
- `custodial_account_label`: String (e.g., `"Relational Dojo Fiscal Sponsor"`, `"Danielle Personal Holding"`, `"IV Main Checking"`)
- `steward_user_id`: UUID (FK $\rightarrow$ `User.id`)
- `source_user_id`: UUID (FK $\rightarrow$ `User.id`, Nullable; donor)
- `source_entity_id`: UUID (FK $\rightarrow$ `Entity.id`, Nullable; e.g., Treasury or Fund)
- `target_entity_id`: UUID (FK $\rightarrow$ `Entity.id`, Nullable; e.g., Fund or Venture)
- `notes`: Text
- `occurred_at`: Timestamp

#### `OfferOrNeed` (Wishes & Resources)

- `id`: UUID (PK)
- `type`: Enum (`OFFER`, `NEED_WISH`)
- `title`: String
- `description`: Text
- `tags`: Array of Strings
- `status`: Enum (`OPEN`, `FULFILLED`, `ARCHIVED`)
- `user_id`: UUID (FK $\rightarrow$ `User.id`)
- `tagged_entity_id`: UUID (FK $\rightarrow$ `Entity.id`, Nullable)
- `created_at`: Timestamp

#### `Comment`

- `id`: UUID (PK)
- `target_type`: Enum (`ENTITY`, `MEETING`, `DOCUMENT`, `DECISION`)
- `target_id`: UUID
- `parent_comment_id`: UUID (Nullable, for threaded replies)
- `author_id`: UUID (FK $\rightarrow$ `User.id`)
- `body`: Text
- `created_at`: Timestamp

---

## 4. Navigation & Core Platform Views

### 4.1 Portal Switcher & Top-Level Navigation

- **IS Web Integration:** Users log into `IS Web`. If `is_iv_member === true`, a top-bar switcher allows toggling between **IS Web** and the **Intentional Ventures (IV) Portal**.
- **IV Portal Navigation Rail:**
  1. **Home / Dashboard** (Switches between _Public IV Homepage_ for guests and _Personal Dashboard_ for IVers)
  2. **IV At-a-Glance** (Public/Member Analytics & System Overview)
  3. **Funds** (Directory & Management of Funding Pools)
  4. **Ventures & Projects** (Directory & Management of Initiatives)
  5. **Meetings** (Shared Calendar, Past Session Logs & Decision Logs)
  6. **Learning Commons** (Searchable `.md` Knowledge Base & AI Query Interface)
  7. **Offers & Needs** (Directory view linking to Profile tabs)
  8. **Network Map** (Filtered IS Web Graph)
  9. **Admin / IV System** (Visible to `IV_ADMIN` or read-only System view for members)

### 4.2 View Specifications

#### A. IV Public Homepage (`visibility = IS_WEB_PUBLIC`)

- Accessible to all IS Web users even if they are not IV members.
- Contains an overview of what Intentional Ventures is, featured public stories/learnings published from the Learning Commons, and upcoming public events.

#### B. Personal User Dashboard

- Default landing view for logged-in IVers.
- Built using the **Composable Block Engine**, allowing users to customize which widgets appear (e.g., _My Ventures_, _My Funds_, _Upcoming Meetings_, _Recent Decisions_, _Offers & Needs Thumbnail_, _IV At-a-Glance Summary_).

#### C. IV "At-a-Glance" & System Analytics View

- Designed for quarterly reviews and async catch-ups.
- **Key Metrics Cards:**
  - Total active IVers (`COUNT(User WHERE is_iv_member = true)`).
  - Total Funds available, allocated, and disbursed.
  - Venture breakdown by stage & affiliation (e.g., _"50 connected projects, 12 internal active ventures, 5 ventures seeking funding for >1 year"_).
- **Interactive Drill-Downs:** Clicking any metric filters the underlying list or opens deeper engagement analytics (page views, recent updates, logged decisions).
- **Circle Packing / Bubble Map Visualization:** Interactive SVG/Canvas visualization rendering Funds, Ventures, and Working Groups as circles dynamically sized by participant count, showing member overlap.

#### D. Shared Network Map (IS Web Overlay)

- Reuses the existing `IS Web` interactive connection graph without duplicating data.
- Adds a **Program Filter Control**: `"Show All IS Web"` vs. `"Filter: Intentional Ventures (IV)"` vs. `"Filter by Specific Fund/Venture"`.

---

## 5. Detailed Functional Specifications by Domain

### 5.1 Composable Block & Widget Engine (Notion-Like Editor)

Every `Entity` page (`Fund`, `Venture`) and `Dashboard` renders from `page_blocks` JSON:

- **Rich-Text Blocks:** Headings (`H1`–`H3`), paragraphs, bullet/numbered lists, callout boxes, dividers, multi-column row layouts (2-column splits), image uploads, photo grids, and link lists.
- **Slash Command Menu (`/`):** Typing `/` in edit mode opens a searchable palette of blocks and interactive widgets.
- **Available Interactive Widgets:**
  1. `MembersWidget`: Displays hosts, co-hosts, and members with avatars and role badges.
  2. `FinancialSummaryWidget`: Displays Fund balance (Committed, Allocated, Spent, Remaining) with progress bars.
  3. `LinkedProjectsWidget`: Renders interactive cards for Ventures funded by or proposed to a Fund (clickable to navigate to the Venture).
  4. `DecisionLogWidget`: Auto-queries `DecisionLog` where `entity_id IN tagged_entity_ids`. Allows adding new decisions inline.
  5. `KanbanBoardWidget`: Lightweight status board (`To Do`, `In Progress`, `Done`) for entity task tracking.
  6. `MeetingsWidget`: Displays upcoming and past `Meeting` records tagged with the entity, including links to recordings and transcripts.
  7. `NetworkMiniMapWidget`: Renders a localized node graph of people connected to this specific entity.
  8. `PollOrFormWidget`: Embeds quick polls or structured intake forms (e.g., _"Apply to this Fund"_).
- **Version History:** Save snapshots of `page_blocks` on update so hosts/admins can view and restore previous versions.
- **Admin Global Widget Injection:** Admins can push a standardized widget (e.g., a new `DecisionLogWidget`) across all entities of type `FUND` while preserving custom layouts.

### 5.2 Funds Domain

- **Directory View:** Filterable by `stage` (`Idea`, `Proposal`, `Active`, `Closed`). Displays cards with fund title, host avatars, remaining balance, and funded project count.
- **Guided Creation Wizard (`Create New Fund`):**
  1. Modal asks: _Fund Name_, _Investment Thesis / Description_, _Initial Stage_, _Co-Hosts_, and _Desired Widgets_ (e.g., Kanban, Linked Projects, Application Form).
  2. System creates the `Entity` (`entity_type = FUND`), assigns creator as `OWNER`, and generates a pre-populated `page_blocks` layout.
- **Application & Comment Flow:** Non-host IVers can comment on a Fund page to ask questions or submit a proposal linking their Venture (`EntityRelation` with `relation_type = PROPOSED_TO`).

### 5.3 Ventures & Projects Domain

- **Directory View:**
  - **Primary Sort/Grouping:** `INTERNAL_IV` ventures appear at the top; `EXTERNAL_PERIPHERAL` projects appear in a collapsible secondary section or lower sort tier so the board isn't overwhelmed if 100+ personal projects exist.
  - **Filters:** Stage (`Idea`, `Proposal`, `Active`, `Closed`), Affiliation (`Internal`, `External`), Seeking Funding (`stage === 'PROPOSAL'`), and Tag.
- **Venture Detail Page:** Supports full block/widget customization, member roster management, nested meeting transcripts, and funding status badges.

### 5.4 Meetings, Shared Calendar & Decision Logs

- **Shared Calendar:** Unified monthly/weekly/list calendar displaying all IV meetings.
  - Event creation supports single events or recurring series, location/video link, Miro board URL, shared notes doc URL, and visibility (`IV_INTERNAL` vs. `IS_WEB_PUBLIC`).
  - Events can tag one or more `Funds` or `Ventures`.
- **Session Detail & Post-Meeting Pipeline:**
  - Displays live collaboration links (Miro, Shared Notes) alongside an inline collaborative notes editor.
  - **Decision Log Entry:** Dedicated UI section to log decisions made during the session and tag them to specific Funds/Ventures. Tagged decisions automatically propagate to the `DecisionLogWidget` on those entity pages.
  - **Automated Transcript Ingestion:** Post-session, hosts can upload a recording or transcript (or trigger an automated transcription/summarization webhook). The resulting `.md` transcript and AI summary are automatically saved into the **Learning Commons** and linked to the meeting.

### 5.5 Learning Commons (Markdown Knowledge Base)

- **Storage Backend:** Stores canonical `.md` files in the database (`Document.markdown_content`), optionally synced with a GitHub repository or Google Drive folder.
- **Ingestion Channels:**
  1. **Automated:** Meeting recordings/transcripts and AI summaries.
  2. **Manual Artifact Upload (`Upload Artifact`):** Users can upload pitch decks (PDF/PPTX converted or summarized to Markdown + original file attachment), Word docs, or paste external URLs (blog posts, Google Docs) tagged to specific Ventures/Funds.
- **Search & AI Query Interface:**
  - Full-text keyword search and metadata filtering (`doc_type`, `tagged_entity_id`, `author`, `date_range`).
  - **Natural Language Q&A (RAG):** A chat/query bar allowing IVers to ask questions across all accessible `.md` transcripts and artifacts (e.g., _"What decisions did the Story Fund make last month regarding media projects?"_), returning cited answers with links to source documents.
- **Access Control Enforcement:** Queries and search results strictly respect `Document.visibility`. If a document is marked `ENTITY_RESTRICTED` to `Fund A`, only members of `Fund A` receive results from that document.

### 5.6 Offers & Needs (Wishes)

- **Profile Integration:** Adds an **Offers & Needs** tab directly onto every user's `IS Web` / `IV` profile so members maintain their own active list of what they can offer and what they wish/need.
- **Directory & Dashboard Widget:** Aggregates open Offers and Needs across all IVers into a filterable feed and surfaces a compact thumbnail widget on the main IV Dashboard.

### 5.7 Financial & Treasury Tracking (`IV System` View)

- Replaces fragile multi-column spreadsheets with a structured **Dual-Layer Ledger**:
  - **Layer 1 — Physical Custody:** Tracks which real-world bank account or fiscal sponsor (e.g., _Relational Dojo_) holds funds and which steward is responsible.
  - **Layer 2 — Conceptual Allocation & Flow:** Visualizes money flows from `Donor Inflows` $\rightarrow$ `General IV Treasury` $\rightarrow$ `Specific Funds` $\rightarrow$ `Venture Disbursements` (and `Returned Unspent Funds`).
- **Visual Flow Breakdown:** Displays interactive progress bars/Sankey flows showing percentages of each Fund that are _Unallocated_, _Allocated_, _Disbursed/Spent_, and _Returned_.
- **Ledger Entry UI:** Admins and Fund Stewards can log inflows (including small individual donations), record conceptual earmarks, and record actual bank transfers with `is_physical_movement` boolean flags.

---

## 6. Non-Functional Requirements & Developer Setup

### 6.1 AI-Assisted Collaborative Development Workflow

To support a distributed team of experienced engineers (`James`, `Narayan`, `Victor`) and newer builders (`Mariah`, `Benya`, `Daryl`):

- **Repository Structure (`IS App` Monorepo / Program Template):**
  - Maintain a standardized setup script and `CLAUDE.md` / `.cursorrules` / agent instruction file at the repo root so AI coding tools (`Claude Code`, `Antigravity`) can automatically bootstrap a developer's local Mac/Windows environment, install dependencies, and scaffold new widgets.
- **Modular Widget Contribution Pattern:**
  - Each custom widget (e.g., `DecisionLogWidget`, `FinancialFlowWidget`, `OffersNeedsWidget`) must be built as a self-contained, strongly typed React component conforming to a standard `WidgetProps` interface (`{ entityId, config, isEditing, onConfigChange }`).
  - This allows contributors to build and test isolated widgets independently in feature branches without causing merge conflicts in the core page engine.

### 6.2 Performance, Security & Privacy

- **Row-Level Security (RLS):** Enforce `Document.visibility` and `Entity.visibility` at the API/database query layer so restricted transcripts or private ventures are never leaked in search or RAG endpoints.
- **Exportability:** Users and Admins can download any Learning Commons document or meeting transcript as a clean `.md` file, and export financial ledgers as `.csv`.

---

## 7. Phased Implementation Roadmap

### Phase 1: Core Scaffold & Polymorphic Foundation

- Set up `Entity` (`FUND`, `VENTURE`, `ORG`), `EntityMember`, and `EntityRelation` schemas within `IS App`.
- Implement the IV Portal toggle on `IS Web` (gated by `is_iv_member`).
- Build the **IV Public Homepage** and **Customizable Personal Dashboard**.
- Integrate the **NoteBlock / Block-Based Page Editor** with basic rich-text blocks, slash commands, and the **Guided Creation Wizard** for Funds and Ventures.

### Phase 2: Meetings, Decision Logs & Offers/Needs

- Build the **Shared Calendar** with single/recurring event creation and `IV_INTERNAL` / `IS_WEB_PUBLIC` visibility toggles.
- Implement the **DecisionLog** model and embeddable `DecisionLogWidget` (supporting cross-tagging to Funds and Ventures).
- Roll out **Offers & Needs (Wishes)** tabs on user profiles and the Dashboard thumbnail widget.

### Phase 3: Learning Commons & Automated Pipelines

- Build the `.md` document repository (`Document` model) with manual **Upload Artifact** support (files + external links) and granular ACLs (`ENTITY_RESTRICTED`).
- Implement automated post-meeting transcript/summary ingestion.
- Add full-text search and the RAG-powered natural language query interface.

### Phase 4: Treasury Ledger & Advanced Visualizations

- Build the **Dual-Layer Financial Ledger** (`FinancialTransaction`) and visual flow breakdowns (`Inflow` $\rightarrow$ `Treasury` $\rightarrow$ `Fund` $\rightarrow$ `Venture`).
- Implement the **IV At-a-Glance** analytics dashboard, circle-packing participation map, and filtered IV Network Map overlay.
