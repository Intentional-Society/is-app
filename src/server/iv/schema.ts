import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import type { IVDashboardConfig, IVEntityMetadata } from "@/lib/iv/types";
import type { IVWidgetInstance } from "@/lib/iv/widgets";

import { profiles, programs } from "../schema";

// Intentional Ventures ("Blue") tables (docs/architecture-iv.md).
// Every core table carries `programId` -> `programs.id` (`ON DELETE CASCADE`)
// so IV features can graduate into general multi-program IS Web modules
// without table migrations. Every table enables RLS with no policies
// (Postgres connection bypasses RLS; PostgREST Data API stays disabled).

export const ivProfileExtensions = pgTable(
  "iv_profile_extensions",
  {
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    programId: uuid("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    ivRole: text("iv_role").notNull().default("member"),
    headline: text("headline"),
    dashboardConfig: jsonb("dashboard_config").$type<IVDashboardConfig>().notNull().default({ widgets: [] }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    primaryKey({ columns: [table.profileId, table.programId] }),
    index("iv_profile_extensions_program_idx").on(table.programId),
    check("iv_profile_extensions_role", sql`${table.ivRole} IN ('member', 'admin')`),
  ],
).enableRLS();

export const ivEntities = pgTable(
  "iv_entities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    entityType: text("entity_type").notNull(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    subtitleOrThesis: text("subtitle_or_thesis"),
    bodyMarkdown: text("body_markdown").notNull().default(""),
    coverImageUrl: text("cover_image_url"),
    themeColor: text("theme_color"),
    stage: text("stage").notNull().default("idea"),
    affiliation: text("affiliation").notNull().default("internal_iv"),
    visibility: text("visibility").notNull().default("iv_internal"),
    widgets: jsonb("widgets").$type<IVWidgetInstance[]>().notNull().default([]),
    metadata: jsonb("metadata").$type<IVEntityMetadata>().notNull().default({}),
    createdBy: uuid("created_by").references(() => profiles.id, { onDelete: "set null" }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("iv_entities_program_slug_uidx").on(table.programId, table.slug),
    index("iv_entities_program_type_stage_idx").on(table.programId, table.entityType, table.stage),
    index("iv_entities_visibility_idx").on(table.visibility),
    check("iv_entities_type", sql`${table.entityType} IN ('fund', 'venture', 'org')`),
    check("iv_entities_stage", sql`${table.stage} IN ('idea', 'proposal', 'active', 'closed')`),
    check("iv_entities_affiliation", sql`${table.affiliation} IN ('internal_iv', 'external_peripheral')`),
    check(
      "iv_entities_visibility",
      sql`${table.visibility} IN ('private', 'members_only', 'iv_internal', 'is_web_public', 'public')`,
    ),
  ],
).enableRLS();

export const ivEntityMembers = pgTable(
  "iv_entity_members",
  {
    entityId: uuid("entity_id")
      .notNull()
      .references(() => ivEntities.id, { onDelete: "cascade" }),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("member"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.entityId, table.profileId] }),
    index("iv_entity_members_profile_idx").on(table.profileId),
    check("iv_entity_members_role", sql`${table.role} IN ('owner', 'co_host', 'member', 'contributor')`),
  ],
).enableRLS();

export const ivEntityRelations = pgTable(
  "iv_entity_relations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceEntityId: uuid("source_entity_id")
      .notNull()
      .references(() => ivEntities.id, { onDelete: "cascade" }),
    targetEntityId: uuid("target_entity_id")
      .notNull()
      .references(() => ivEntities.id, { onDelete: "cascade" }),
    relationType: text("relation_type").notNull(),
    amount: numeric("amount", { precision: 14, scale: 2 }),
    status: text("status").notNull().default("pending"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("iv_entity_relations_source_idx").on(table.sourceEntityId),
    index("iv_entity_relations_target_idx").on(table.targetEntityId),
    check("iv_entity_relations_no_self", sql`${table.sourceEntityId} != ${table.targetEntityId}`),
    check(
      "iv_entity_relations_type",
      sql`${table.relationType} IN ('funded_by', 'proposed_to', 'sub_project_of', 'partners_with')`,
    ),
    check(
      "iv_entity_relations_status",
      sql`${table.status} IN ('pending', 'approved', 'active', 'completed', 'rejected')`,
    ),
  ],
).enableRLS();

export const ivEntityVersions = pgTable(
  "iv_entity_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entityId: uuid("entity_id")
      .notNull()
      .references(() => ivEntities.id, { onDelete: "cascade" }),
    editedBy: uuid("edited_by").references(() => profiles.id, { onDelete: "set null" }),
    bodyMarkdown: text("body_markdown").notNull(),
    widgets: jsonb("widgets").$type<IVWidgetInstance[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("iv_entity_versions_entity_created_idx").on(table.entityId, table.createdAt)],
).enableRLS();

export const ivSessions = pgTable(
  "iv_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    // Adapter hook: will reference IS Web's `events` occurrence once shipped.
    externalEventId: uuid("external_event_id"),
    title: text("title").notNull(),
    description: text("description"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    locationOrUrl: text("location_or_url"),
    visibility: text("visibility").notNull().default("iv_internal"),
    miroBoardUrl: text("miro_board_url"),
    sharedNotesUrl: text("shared_notes_url"),
    minutesMarkdown: text("minutes_markdown"),
    recordingUrl: text("recording_url"),
    hostId: uuid("host_id").references(() => profiles.id, { onDelete: "set null" }),
    taggedEntityIds: uuid("tagged_entity_ids").array().notNull().default(sql`'{}'::uuid[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("iv_sessions_program_starts_idx").on(table.programId, table.startsAt),
    check(
      "iv_sessions_visibility",
      sql`${table.visibility} IN ('private', 'members_only', 'iv_internal', 'is_web_public', 'public')`,
    ),
  ],
).enableRLS();

export const ivDecisions = pgTable(
  "iv_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    summary: text("summary").notNull(),
    rationale: text("rationale"),
    decidedAt: timestamp("decided_at", { withTimezone: true }).notNull().defaultNow(),
    sessionId: uuid("session_id").references(() => ivSessions.id, { onDelete: "set null" }),
    taggedEntityIds: uuid("tagged_entity_ids").array().notNull().default(sql`'{}'::uuid[]`),
    participantIds: uuid("participant_ids").array().notNull().default(sql`'{}'::uuid[]`),
    visibility: text("visibility").notNull().default("iv_internal"),
    createdBy: uuid("created_by").references(() => profiles.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("iv_decisions_program_decided_idx").on(table.programId, table.decidedAt),
    index("iv_decisions_session_idx").on(table.sessionId),
    check(
      "iv_decisions_visibility",
      sql`${table.visibility} IN ('private', 'members_only', 'iv_internal', 'is_web_public', 'public')`,
    ),
  ],
).enableRLS();

export const ivDocuments = pgTable(
  "iv_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    docType: text("doc_type").notNull().default("note"),
    markdownContent: text("markdown_content").notNull().default(""),
    externalUrl: text("external_url"),
    storagePath: text("storage_path"),
    visibility: text("visibility").notNull().default("iv_internal"),
    allowedEntityIds: uuid("allowed_entity_ids").array().notNull().default(sql`'{}'::uuid[]`),
    taggedEntityIds: uuid("tagged_entity_ids").array().notNull().default(sql`'{}'::uuid[]`),
    sessionId: uuid("session_id").references(() => ivSessions.id, { onDelete: "set null" }),
    uploadedBy: uuid("uploaded_by").references(() => profiles.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("iv_documents_program_slug_uidx").on(table.programId, table.slug),
    index("iv_documents_program_type_idx").on(table.programId, table.docType),
    check(
      "iv_documents_type",
      sql`${table.docType} IN ('meeting_transcript', 'meeting_summary', 'pitch_deck', 'article_link', 'uploaded_file', 'note', 'story')`,
    ),
    check(
      "iv_documents_visibility",
      sql`${table.visibility} IN ('private', 'entity_restricted', 'iv_internal', 'is_web_public', 'public')`,
    ),
  ],
).enableRLS();

export const ivTransactions = pgTable(
  "iv_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    transactionType: text("transaction_type").notNull(),
    isPhysicalMovement: boolean("is_physical_movement").notNull().default(false),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    currency: text("currency").notNull().default("USD"),
    custodialAccountLabel: text("custodial_account_label"),
    stewardId: uuid("steward_id").references(() => profiles.id, { onDelete: "set null" }),
    sourceProfileId: uuid("source_profile_id").references(() => profiles.id, { onDelete: "set null" }),
    sourceEntityId: uuid("source_entity_id").references(() => ivEntities.id, { onDelete: "set null" }),
    targetEntityId: uuid("target_entity_id").references(() => ivEntities.id, { onDelete: "set null" }),
    notes: text("notes"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid("created_by").references(() => profiles.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("iv_transactions_program_occurred_idx").on(table.programId, table.occurredAt),
    index("iv_transactions_target_idx").on(table.targetEntityId),
    check(
      "iv_transactions_type",
      sql`${table.transactionType} IN ('inflow_donation', 'conceptual_allocation', 'disbursement', 'return_unspent', 'physical_transfer')`,
    ),
  ],
).enableRLS();

export const ivComments = pgTable(
  "iv_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    parentCommentId: uuid("parent_comment_id").references((): AnyPgColumn => ivComments.id, {
      onDelete: "cascade",
    }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("iv_comments_target_idx").on(table.programId, table.targetType, table.targetId, table.createdAt),
    check("iv_comments_target_type", sql`${table.targetType} IN ('entity', 'session', 'document', 'decision')`),
  ],
).enableRLS();
