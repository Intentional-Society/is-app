# Development Plan — Intentional Ventures (IV) Platform

**Integration Branch:** `IV-setup` (never merge to `main` or run `prod:db:expand` until a milestone is reviewed and tested)  
**Architecture Reference:** [`docs/architecture-iv.md`](architecture-iv.md)  
**Cross-Repo Index:** `../network-platforms-meta/`

---

## 1. Parallel Workstream Ownership (Tracks A–G)

To allow experienced engineers (`James`, `Narayan`, `Victor`) and newer / AI-assisted builders (`Mariah`, `Benya`, `Daryl`) to build features in parallel without merge conflicts, each track owns a dedicated set of files and routes.

| Track                                                    | Scope & Deliverables                                                                                                                                                                                   | Owned Files (Exclusive Write Area)                                                                                                                                                                                                                            | Reference Files in Sibling Repos                                                                                     |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **Track A: Core Shell, Auth Tiers, Network & Dashboard** | Portal switcher, public `/iv` + `?view=public`, personal `dashboard_config` editor (`PATCH /api/iv/portal/dashboard`), filtered `/iv/network` & mini-map, circle-packing overview                      | `src/app/iv/page.tsx`, `src/app/iv/network/**`, `src/components/iv/{iv-shell,dashboard-customizer,circle-packing-map}.tsx`, `src/components/iv/widgets/{at-a-glance-widget,network-mini-map-widget}.tsx`, `src/server/iv/{overview,network,portal-routes}.ts` | `../stewards-platform-staging/src/pages/stewards/dashboard.astro`                                                    |
| **Track B: Funds Domain**                                | Guided "Create Fund" Wizard, edit Fund thesis/stage/widgets, version snapshots & restore, Fund proposals (`proposed_to` -> `funded_by`), Fund comments                                                 | `src/app/iv/funds/**`, `src/components/iv/funds/**`, `src/components/iv/widgets/{financial-summary-widget,entity-cards-widget}.tsx`, `src/server/iv/funds-routes.ts`                                                                                          | `../CHSF Platform/src/pages/members/workinggroups/`, `../CHSF Platform/src/pages/api/pages/[id]/` (locks & versions) |
| **Track C: Ventures & Projects Domain**                  | Guided "Create Venture" Wizard, affiliation & stage filters, interactive `KanbanWidget`, member roster edits, version history snapshots & restore                                                      | `src/app/iv/ventures/**`, `src/components/iv/ventures/**`, `src/components/iv/widgets/{kanban-widget,members-roster-widget}.tsx`, `src/server/iv/ventures-routes.ts`                                                                                          | `../CHSF Platform/src/lib/blocks/widgets.ts`                                                                         |
| **Track D: Meetings & Decision Logs**                    | Create/edit meetings (`events` + `iv_events`), log & tag `iv_decisions`, inline collaborative notes, post-meeting Learning Commons publishing                                                          | `src/app/iv/meetings/**`, `src/components/iv/meetings/**`, `src/components/iv/widgets/{decision-log-widget,meetings-list-widget}.tsx`, `src/server/iv/{meetings,meetings-routes}.ts`                                                                          | `../limicon-app/docs/feature-sessions.md`, `../CHSF Platform/src/pages/api/circles/decisions.ts`                     |
| **Track E: Learning Commons**                            | Upload Artifact form (`.md` + Supabase Storage bucket `iv-commons` signed downloads + URL link), `entity_restricted` ACL editor, `/iv/commons/[slug]` detail & `.md` export                            | `src/app/iv/commons/**`, `src/components/iv/commons/**`, `src/server/iv/{commons,commons-storage,commons-routes}.ts`                                                                                                                                          | `../CHSF Platform/src/pages/api/commons.ts`, `../limicon-app/app/routes/members/feedback-form.tsx`                   |
| **Track F: IV System, Dual-Layer Treasury & Admin**      | Record `iv_transactions` (physical vs. conceptual), RFC-4180 CSV export, Sankey/flow breakdown (`Inflows -> Treasury -> Funds -> Ventures`), IV Admin member/role enrollment & global widget injection | `src/app/iv/system/**`, `src/components/iv/treasury/**`, `src/server/iv/{treasury,admin,treasury-routes}.ts`                                                                                                                                                  | `src/app/myweb/` (existing `xyflow` + `d3-force` graph in `is-app`)                                                  |
| **Track G: Orange (IS Web) Adapter Bindings**            | Wire `/iv/offers` to IS Web Wishes (#656), IV meetings to IS Web calendaring, `recordingUrl` to Bunny Stream                                                                                           | `src/lib/iv/adapters.ts`, `src/app/iv/offers/**`, `src/components/iv/widgets/orange-stubs-widget.tsx`                                                                                                                                                         | `docs/spec-wishes.md`, `docs/design-events.md`, `docs/design-calendaring.md`, `docs/design-video.md`                 |

### Shared Coordination Files (Coordinate Before Editing)

Only modify these shared files in small, isolated PRs into `IV-setup` (never bundle unrelated edits):

- `src/server/iv/schema.ts` + `drizzle/*.sql` (schema changes)
- `src/server/iv/router.ts` (mount sub-routers per track using `.route("/funds", fundsRoutes)` so `router.ts` edits stay 1–2 lines)
- `src/lib/iv/types.ts` & `src/lib/iv/widgets.ts` (shared contracts)

---

## 2. Step-by-Step Builder Workflow (Human + AI Agents)

### First-Time Local Setup

1. Follow `docs/setup-dev-machine.md` (Node `26.x`, Docker Desktop).
2. Checkout `IV-setup` (or create an isolated worktree lane off `IV-setup` using `npm run make_lane_inside_worktree` so multiple builders/agents can run Postgres + Next.js concurrently on separate ports):

   ```bash
   git fetch origin
   git checkout -b iv/<track>-<feature> origin/IV-setup
   npm install
   npm run dev:db
   npm run seed:dev
   npm run dev
   ```
3. Sign in locally at `http://localhost:3000/signin` using the dev demo panel (`aria.chen@example.com` / `password`, who is seeded as an `IV Admin` in `scripts/seed-iv-dev.ts`), then open `http://localhost:3000/iv`.

### Adding a New Modular Widget (2-Step Pattern)

1. Define the widget's config interface in `src/lib/iv/widgets.ts` (`IVWidgetType`, `IVWidgetConfigMap`, `IV_WIDGET_CATALOG`).
2. Create `src/components/iv/widgets/<my-widget>.tsx` implementing `IVWidgetProps<"<my_type>">` and register its `case` in `src/components/iv/widget-renderer.tsx`.
3. Add a unit test in `tests/functional/client/iv-widgets.test.tsx`.

### Adding a New IV API Endpoint

1. Write pure query/mutation helpers in your track's `src/server/iv/<domain>.ts` module.
2. Chain the route on a track `Hono` router (or `src/server/iv/router.ts`) with `jsonBody(...)` validation and explicit `resolveIVProgram()` + `resolveIVViewer()` checks. **Never break Hono method chaining**, or `hc<ApiRoutes>` loses type inference.
3. Consume it in Server Components via `serverApiClient.api.iv.*` and in Client Components via `apiClient.api.iv.*` + TanStack Query (`src/app/iv/query-keys.ts`). Never import `@/server/*` in `src/app/**` or `src/components/**`.

### Adding a Database Change (If Needed)

1. Edit `src/server/iv/schema.ts` (always include `programId`, `.enableRLS()`, and indexes on `WHERE`/`JOIN` columns).
2. Run `npx drizzle-kit generate --name=<short_name>`.
3. Verify `drizzle/*.sql` contains **no** DDL targeting `"auth".*`, and run `npm run test:functional` (`migration-journal.test.ts` checks both invariants).
4. Update `scripts/seed-iv-dev.ts` with local seed fixtures.

### Verification Gate Before Opening a PR into `IV-setup`

Run all of these with zero errors:

```bash
npm run lint
npm run typecheck
npm run test:functional
npm run build
```

---

## 3. Phased Delivery Roadmap

### Phase 0: Meta-Repo, Schema, ACLs & Modular Read Shell (Complete)

- Standalone `network-platforms-meta` index across all 4 platforms.
- Registered `"intentional-ventures"` in `src/lib/program-features.ts`.
- 10 `iv_*` Drizzle tables + migration `0018` + idempotent `scripts/seed-iv-dev.ts`.
- Modular `src/server/iv/` Hono router (`/api/iv/public`, `/portal`, `/entities`, `/entities/:slug`, `/meetings`, `/commons`, `/treasury`) with full 4-tier ACL enforcement.
- Working SSR read views for `/iv` (Public + Dashboard), `/iv/funds`, `/iv/ventures`, `/iv/meetings`, `/iv/commons`, `/iv/offers`, and `/iv/system`, plus `WidgetRenderer` & modular widget catalog (`IV_WIDGET_CATALOG`).

### Phase 1: Entity CRUD, Guided Creation Wizards & Page Editing (Tracks A, B, C — Complete)

- Guided "Create Fund" (`POST /api/iv/funds`) and "Create Venture" (`POST /api/iv/ventures`) wizards seeding default `widgets` & `bodyMarkdown`.
- Inline `MarkdownEditor` + interactive `KanbanWidget` + widget config editing with `iv_entity_versions` snapshot & restore (`GET/POST .../versions`).
- Fund/Venture membership management (`iv_entity_members`), Funding Proposal links (`iv_entity_relations`), and threaded comments in the shared `comments` table.
- Personal dashboard widget ordering & preview (`PATCH /api/iv/portal/dashboard`), `?view=public` toggle, and filtered `/iv/network` + `NetworkMiniMapWidget`.

### Phase 2: Meetings, Decision Logs & Learning Commons Ingestion (Tracks D, E — Complete)

- Create/edit meetings as IS Web events with an `iv_events` record, inline `DecisionLog` creation with automatic entity tagging, and meeting-to-Commons minutes/transcript publishing (`POST /api/iv/meetings/events/:id/publish-to-commons`).
- Upload Artifact flow in `/iv/commons` (`.md` authoring, Supabase Storage `iv-commons` bucket with signed downloads up to 20 MB, external URL links, `entity_restricted` ACL picker, `/iv/commons/[slug]` detail, and `.md` export).

### Phase 3: Dual-Layer Ledger Entry, Admin Controls & Visual Analytics (Track F — Complete)

- Interactive `iv_transactions` entry form (`is_physical_movement` toggle, source/target entity pickers) + RFC-4180 `.csv` export (`GET /api/iv/treasury/export.csv`).
- At-a-Glance flow breakdown (`Inflows -> Treasury -> Funds -> Ventures`) & interactive D3 circle-packing participation map (`CirclePackingMap`).
- IV Admin controls (`/iv/system`) for member/role enrollment (`/api/iv/treasury/admin/members`) and global widget injection (`/api/iv/treasury/admin/inject-widget`).

### Phase 4: IS Web Orange Adapter Hookups & Automated Intelligence (Tracks E, G — Next)

- Connect `/iv/offers` to IS Web Wishes (`docs/spec-wishes.md`, #656).
- Get IV meetings onto invitees' calendars through IS Web calendaring (`docs/design-calendaring.md`).
- Connect `iv_events.recordingUrl` to IS Web Bunny Stream (`docs/design-video.md`) and wire external post-meeting transcript webhook.
- Add external LLM RAG / natural-language Q&A over ACL-filtered `iv_documents`.
