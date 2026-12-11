# Architecture — Intentional Ventures (IV) Platform

**Status:** Scaffolded (Phase 0 on `IV-setup`, 2026-12-04)  
**Discovery Inputs:** [`iv-app/intentional_ventures_iv_platform_prd_v2.md`](../iv-app/intentional_ventures_iv_platform_prd_v2.md), [`iv-app/IV-app architecture diagram.png`](../iv-app/IV-app%20architecture%20diagram.png)  
**Cross-Platform Index:** `../network-platforms-meta/`

---

## 1. Purpose & Core Principle

The **Intentional Ventures (IV) Platform** is a modular workspace nested inside **IS Web (`is-app`)** at `/iv`. Rather than building a standalone app or duplicating IS Web's identity, relational graph, or program infrastructure, IV:

1. Plugs into IS Web's **Program Feature** mechanism (`"intentional-ventures"` in `src/lib/program-features.ts` + `program_features` table).
2. Reuses built IS Web foundations directly (**Orange — Built**).
3. Isolates in-flight IS Web capabilities behind typed adapters (**Orange — Deferred via Adapters**) so core IS Web teams can ship them once without IV creating duplicate tables.
4. Scopes all IV domain tables (**Blue — Native IV**) with `program_id UUID NOT NULL REFERENCES programs(id) ON DELETE CASCADE` so any IV module can graduate cleanly into a general multi-program IS Web feature (`docs/design-programs.md`).

---

## 2. Orange (IS Web) vs. Blue (IV) Boundary

| Capability                         | Color / Owner   | Status in `is-app`                                                                           | Implementation Strategy                                                                                                         |
| ---------------------------------- | --------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Auth, Sessions & Invites           | Orange (IS Web) | Built (`auth.users`, `invites`, `requireAuth`)                                               | Inherited directly; `/api/iv/public` is the only public IV endpoint.                                                            |
| Member Profiles & Directory        | Orange (IS Web) | Built (`profiles`, `/members`, `/me`)                                                        | Reused directly; `iv_profile_extensions` adds `(profile_id, program_id)` IV role & `dashboard_config`.                          |
| Network Map & Connections          | Orange (IS Web) | Built (`relations`, `/myweb`)                                                                | Reused directly; future overlay adds IV program/entity filters on top of `/myweb`.                                              |
| Program Enrollment & Admin         | Orange (IS Web) | Built (`programs`, `profile_programs`, `program_features`)                                   | Active IV membership = `profile_programs.leftAt IS NULL` for a program with `"intentional-ventures"` attached.                  |
| Markdown Authoring & Render        | Orange (IS Web) | Built (`MarkdownEditor`, `Markdown`)                                                         | Reused for entity pages, sessions, and Learning Commons `.md` artifacts.                                                        |
| **Offers & Needs (Wishes)**        | Orange (IS Web) | In flight (`docs/spec-wishes.md`, #656)                                                      | **Adapter (`src/lib/iv/adapters.ts`, `/iv/offers`):** No competing `OfferOrNeed` table.                                         |
| **Events & Calendaring**           | Orange (IS Web) | Draft (`docs/design-events.md`, `docs/design-calendaring.md`)                                | **Adapter (`iv_sessions.external_event_id`):** IV stores agendas, minutes & decisions; binds to IS Events when shipped.         |
| **Video Recordings**               | Orange (IS Web) | Draft (`docs/design-video.md`, Bunny Stream)                                                 | **Adapter (`iv_sessions.recording_url`, `iv_documents.storage_path`):** Links to IS Video IDs once built.                       |
| **Messaging**                      | Orange (IS Web) | Planned                                                                                      | **Adapter:** Phase 1 uses IS Web profile links & shared `comments`.                                                             |
| **Funds & Ventures (Polymorphic)** | Blue (IV)       | Scaffolded (`iv_entities`, `iv_entity_members`, `iv_entity_relations`, `iv_entity_versions`) | Unified polymorphic entities (`fund` \| `venture` \| `org`) with stage, affiliation, visibility, Markdown body & JSONB widgets. |
| **Sessions & Decision Logs**       | Blue (IV)       | Scaffolded (`iv_sessions`, `iv_decisions`)                                                   | Cross-tagged to Funds/Ventures via `tagged_entity_ids`; rendered via `DecisionLogWidget`.                                       |
| **Learning Commons**               | Blue (IV)       | Scaffolded (`iv_documents`)                                                                  | Canonical `.md` storage + keyword search (`ilike` v1) + `entity_restricted` ACLs.                                               |
| **Dual-Layer Treasury**            | Blue (IV)       | Scaffolded (`iv_transactions`)                                                               | Separates `is_physical_movement` bank custody from conceptual fund earmarks.                                                    |

---

## 3. Data Model (`src/server/iv/schema.ts`)

All 10 `iv_*` tables live in `src/server/iv/schema.ts`, are re-exported from `src/server/schema.ts`, and follow IS Web rules (RLS enabled with no policies; `timestamptz` UTC end-to-end; `program_id` FK with `ON DELETE CASCADE`):

- `iv_profile_extensions`: `(profile_id, program_id)` PK, `iv_role` (`member | admin`), `headline`, `dashboard_config` JSONB.
- `iv_entities`: `program_id`, `entity_type` (`fund | venture | org`), unique `(program_id, slug)`, `title`, `subtitle_or_thesis`, `body_markdown`, `stage` (`idea | proposal | active | closed`), `affiliation` (`internal_iv | external_peripheral`), `visibility`, `widgets` JSONB (`IVWidgetInstance[]`), `metadata` JSONB.
- `iv_entity_members`: `(entity_id, profile_id)` PK, `role` (`owner | co_host | member | contributor`).
- `iv_entity_relations`: directed edges (`funded_by | proposed_to | sub_project_of | partners_with`) with `amount`, `status`, and `source_entity_id != target_entity_id`.
- `iv_entity_versions`: snapshots of `(body_markdown, widgets)` for version history / restore.
- `iv_sessions`: IV meetings with `external_event_id`, `miro_board_url`, `shared_notes_url`, `minutes_markdown`, `recording_url`, `tagged_entity_ids`.
- `iv_decisions`: governance decisions with `session_id`, `tagged_entity_ids`, `participant_ids`, `visibility`.
- `iv_documents`: Learning Commons `.md` artifacts with `doc_type`, `external_url`, `storage_path`, `visibility`, `allowed_entity_ids`, `tagged_entity_ids`.
- `iv_transactions`: dual-layer ledger with `transaction_type`, `is_physical_movement`, `amount`, `custodial_account_label`, `steward_id`, `source_entity_id`, `target_entity_id`.
- Comments use the shared `comments` table, with `commentable_type` set to the target table (`iv_entities | iv_sessions | iv_documents | iv_decisions`) and replies threaded by `parent_comment_id`.

---

## 4. Viewer Tiers & Access Control (`src/server/iv/access.ts`)

| Viewer Tier            | How Resolved                                                                 | Visible `iv_entities` / `iv_documents`                                                                             | Special Access                                                           |
| ---------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `visitor` (signed out) | No Supabase session                                                          | `public` only                                                                                                      | `/iv` Public Homepage + `/api/iv/public` only.                           |
| `is_member`            | Signed-in IS Web user, not enrolled in IV program                            | `public`, `is_web_public`                                                                                          | Sees public overview & IS-Web-public items; `/iv/system` returns `403`.  |
| `iv_participant`       | Active `profile_programs` row (`leftAt IS NULL`) for IV program              | `public`, `is_web_public`, `iv_internal`, plus `members_only`/`entity_restricted` where member, plus own `private` | Full `/iv` Dashboard, Funds, Ventures, Meetings, Commons, Treasury view. |
| `iv_admin`             | Non-E2E-capped `profiles.is_admin` OR (`isParticipant && iv_role = 'admin'`) | All non-`private` (including `entity_restricted` & `members_only`), plus own `private`                             | Global edit & moderation powers across IV workspaces.                    |

Note: Site admins flagged as E2E accounts (`isE2EAccount`) are capped so unreviewed branch tests cannot escalate privileges (`src/server/auth-middleware.ts`).

---

## 5. Modular Composable Pages & Widget Contract

Every Fund, Venture, and Personal Dashboard renders:

1. A Markdown body (`Markdown` / `MarkdownEditor`)
2. An ordered `widgets: IVWidgetInstance[]` JSONB array rendered by `WidgetRenderer` (`src/components/iv/widget-renderer.tsx`)

Each widget is a self-contained React component under `src/components/iv/widgets/` implementing `IVWidgetProps<TType>` (`src/lib/iv/widgets.ts`). Adding a new widget touches only two registration points (the type entry in `src/lib/iv/widgets.ts` and the switch case in `src/components/iv/widget-renderer.tsx`), minimizing merge conflicts across parallel builders.

---

## 6. Graduation Path to General IS Web Features

Because every IV table scopes data by `program_id` and IV gates access through `program_features`:

- Any mature IV capability (e.g., `decision-log`, `learning-commons`, `funds`) can be registered as its own key in `src/lib/program-features.ts`, mounted at `/api/programs/:id/<feature-key>/…` behind `requireProgramFeature(key)`, and rendered as a `<Suspense>` section on `/programs/[slug]` (`docs/design-programs.md`) with zero database redesign.
