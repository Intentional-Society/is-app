import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import type {
  IVAffiliation,
  IVDashboardConfig,
  IVDocumentType,
  IVEntityMetadata,
  IVEntityStage,
  IVEntityType,
  IVMemberRole,
  IVRelationStatus,
  IVRelationType,
  IVRole,
  IVTransactionType,
} from "@/lib/iv/types";
import type { IVWidgetInstance } from "@/lib/iv/widgets";

import { events, profiles, programs } from "../schema";

// Intentional Ventures ("Blue") tables (docs/architecture-iv.md).
// Every core table carries `programId` -> `programs.id` (`ON DELETE CASCADE`);
// `iv_events` reaches its program through `events`. Every table enables RLS
// with no policies (Postgres connection bypasses RLS; PostgREST Data API
// stays disabled). `visible_to` columns hold access keys
// (docs/design-access-control.md); an empty list means the creator only.

export const ivProfileExtensions = pgTable(
  "iv_profile_extensions",
  {
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    programId: uuid("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    ivRole: text("iv_role").$type<IVRole>().notNull().default("member"),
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
    entityType: text("entity_type").$type<IVEntityType>().notNull(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    subtitleOrThesis: text("subtitle_or_thesis"),
    bodyMarkdown: text("body_markdown").notNull().default(""),
    coverImageUrl: text("cover_image_url"),
    themeColor: text("theme_color"),
    stage: text("stage").$type<IVEntityStage>().notNull().default("idea"),
    affiliation: text("affiliation").$type<IVAffiliation>().notNull().default("internal_iv"),
    visibleTo: text("visible_to").array().notNull().default(sql`'{}'::text[]`),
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
    check("iv_entities_type", sql`${table.entityType} IN ('fund', 'venture', 'org')`),
    check("iv_entities_stage", sql`${table.stage} IN ('idea', 'proposal', 'active', 'closed')`),
    check("iv_entities_affiliation", sql`${table.affiliation} IN ('internal_iv', 'external_peripheral')`),
  ],
).enableRLS();

// Who belongs to an entity. Each row names exactly one member: a profile, an
// entity (whose members belong too) or a program (whose current participants
// belong). Group rows are the only way membership nests; business relations
// in iv_entity_relations grant nothing (docs/design-access-control.md).
// Roles other than 'member' are for people.
export const ivEntityMembers = pgTable(
  "iv_entity_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entityId: uuid("entity_id")
      .notNull()
      .references(() => ivEntities.id, { onDelete: "cascade" }),
    profileId: uuid("profile_id").references(() => profiles.id, { onDelete: "cascade" }),
    memberEntityId: uuid("member_entity_id").references(() => ivEntities.id, { onDelete: "cascade" }),
    memberProgramId: uuid("member_program_id").references(() => programs.id, { onDelete: "cascade" }),
    role: text("role").$type<IVMemberRole>().notNull().default("member"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Member-first, so each also serves "which entities is this member in".
    unique("iv_entity_members_profile_entity_unique").on(table.profileId, table.entityId),
    unique("iv_entity_members_member_entity_unique").on(table.memberEntityId, table.entityId),
    unique("iv_entity_members_member_program_unique").on(table.memberProgramId, table.entityId),
    index("iv_entity_members_entity_idx").on(table.entityId),
    check(
      "iv_entity_members_one_member",
      sql`num_nonnulls(${table.profileId}, ${table.memberEntityId}, ${table.memberProgramId}) = 1`,
    ),
    check("iv_entity_members_no_self", sql`${table.memberEntityId} != ${table.entityId}`),
    check("iv_entity_members_role", sql`${table.role} IN ('owner', 'co_host', 'member', 'contributor')`),
    check("iv_entity_members_group_role", sql`${table.profileId} IS NOT NULL OR ${table.role} = 'member'`),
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
    relationType: text("relation_type").$type<IVRelationType>().notNull(),
    amount: numeric("amount", { precision: 14, scale: 2 }),
    status: text("status").$type<IVRelationStatus>().notNull().default("pending"),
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

// What IV adds to an IS Web event (docs/design-events.md). The event row holds
// the program, title, times, location, visibility and creator; this row holds
// the meeting record. An IV-program event made outside IV has no row here.
export const ivEvents = pgTable("iv_events", {
  eventId: uuid("event_id")
    .primaryKey()
    .references(() => events.id, { onDelete: "cascade" }),
  miroBoardUrl: text("miro_board_url"),
  sharedNotesUrl: text("shared_notes_url"),
  minutesMarkdown: text("minutes_markdown"),
  recordingUrl: text("recording_url"),
  taggedEntityIds: uuid("tagged_entity_ids").array().notNull().default(sql`'{}'::uuid[]`),
}).enableRLS();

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
    eventId: uuid("event_id").references(() => events.id, { onDelete: "set null" }),
    taggedEntityIds: uuid("tagged_entity_ids").array().notNull().default(sql`'{}'::uuid[]`),
    participantIds: uuid("participant_ids").array().notNull().default(sql`'{}'::uuid[]`),
    visibleTo: text("visible_to").array().notNull().default(sql`'{}'::text[]`),
    createdBy: uuid("created_by").references(() => profiles.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("iv_decisions_program_decided_idx").on(table.programId, table.decidedAt),
    index("iv_decisions_event_idx").on(table.eventId),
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
    docType: text("doc_type").$type<IVDocumentType>().notNull().default("note"),
    markdownContent: text("markdown_content").notNull().default(""),
    externalUrl: text("external_url"),
    storagePath: text("storage_path"),
    visibleTo: text("visible_to").array().notNull().default(sql`'{}'::text[]`),
    taggedEntityIds: uuid("tagged_entity_ids").array().notNull().default(sql`'{}'::uuid[]`),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "set null" }),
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
  ],
).enableRLS();

export const ivTransactions = pgTable(
  "iv_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    transactionType: text("transaction_type").$type<IVTransactionType>().notNull(),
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
