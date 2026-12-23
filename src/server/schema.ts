import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  pgSchema,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

// For FKs only; drizzle-kit's schemaFilter keeps it from managing the table.
const authSchema = pgSchema("auth");
export const authUsers = authSchema.table("users", {
  id: uuid("id").primaryKey(),
  email: text("email"),
});

// Every public table has RLS on with no policies. Drizzle connects as
// `postgres`, which bypasses RLS. With the Data API disabled
// (docs/doc-supabase.md), RLS is the backstop if it's ever re-enabled.

export const profiles = pgTable("profiles", {
  id: uuid("id")
    .primaryKey()
    .references(() => authUsers.id),
  displayName: text("display_name"),
  slug: text("slug").unique(),
  bio: text("bio"),
  keywords: text("keywords").array().notNull().default(sql`'{}'::text[]`),
  location: text("location"),
  supplementaryInfo: text("supplementary_info"),
  referredBy: uuid("referred_by").references((): AnyPgColumn => profiles.id, {
    onDelete: "set null",
  }),
  referredByLegacy: text("referred_by_legacy"),
  // The invite this member signed up with, either kind. RESTRICT keeps a used
  // invite from being deleted (docs/design-invites.md).
  referredByInvite: uuid("referred_by_invite").references((): AnyPgColumn => invites.id, {
    onDelete: "restrict",
  }),
  // A Storage object path (#131); the SQL column keeps its old name.
  avatarPath: text("avatar_url"),
  emergencyContact: text("emergency_contact"),
  isAdmin: boolean("is_admin").notNull().default(false),
  // Invisible to non-admins everywhere; admins see them, so it's reversible
  // (#168).
  hidden: boolean("hidden").notNull().default(false),
  lastSignedAgreements: timestamp("last_signed_agreements", { withTimezone: true }),
  lastUpdatedProfile: timestamp("last_updated_profile", { withTimezone: true }),
  lastReviewedPrograms: timestamp("last_reviewed_programs", { withTimezone: true }),
  currentIntention: text("current_intention"),
  intentionUpdatedAt: timestamp("intention_updated_at", { withTimezone: true }),
  lastUpdatedWeb: timestamp("last_updated_web", { withTimezone: true }),
  // Set by the sync when it first finds the subscriber; stable across email
  // changes.
  buttondownSubscriberId: text("buttondown_subscriber_id"),
  // Set by the member (POST /me/deactivate); hides them from members. Admins
  // reactivate by clearing it. `hidden` is the admin's flag.
  deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
  hasPassword: boolean("has_password").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
}).enableRLS();

export const programs = pgTable("programs", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  blurb: text("blurb"),
  description: text("description"),
  // Archived programs are hidden from members.
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  // Gates self-serve joining, closed by default so a new program takes no
  // signups before the admin is ready.
  signupsOpen: boolean("signups_open").notNull().default(false),
  // The exact Buttondown tag to manage; NULL keeps the program out of sync.
  buttondownTag: text("buttondown_tag"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

// Lease locks for sync jobs: one row per held lock, deleted on release.
// Acquired by INSERT … ON CONFLICT DO UPDATE WHERE expired.
export const syncLocks = pgTable("sync_locks", {
  name: text("name").primaryKey(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }).notNull(),
  acquiredBy: text("acquired_by").notNull(),
}).enableRLS();

// Soft-deleted: leftAt is NULL while joined. assignedAt is the first join and
// survives leave and rejoin.
export const profilePrograms = pgTable(
  "profile_programs",
  {
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    programId: uuid("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp("left_at", { withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.profileId, table.programId] })],
).enableRLS();

export const invites = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    // Admin-created and shareable: redeeming leaves the row untouched, and
    // profiles.referred_by_invite records who used it.
    multiUse: boolean("multi_use").notNull().default(false),
    createdBy: uuid("created_by").references(() => profiles.id, {
      onDelete: "set null",
    }),
    note: text("note").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    redeemedBy: uuid("redeemed_by").references(() => profiles.id, {
      onDelete: "set null",
    }),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    // The SQL column keeps its old name.
    relationValue: integer("creator_value"),
  },
  (table) => [
    // Deleting the redeemer nulls redeemed_by and keeps redeemed_at, so the
    // invite stays used.
    check("invites_redeemer_has_time", sql`${table.redeemedBy} IS NULL OR ${table.redeemedAt} IS NOT NULL`),
    check(
      "invites_multi_use_shape",
      sql`NOT ${table.multiUse} OR (${table.redeemedAt} IS NULL AND ${table.relationValue} IS NULL)`,
    ),
    check("invites_expires_after_created", sql`${table.expiresAt} > ${table.createdAt}`),
    check(
      "invites_creator_value_range",
      sql`${table.relationValue} IS NULL OR (${table.relationValue} BETWEEN 1 AND 4)`,
    ),
  ],
).enableRLS();

export const relations = pgTable(
  "relations",
  {
    // The SQL columns keep their old names.
    relatorId: uuid("rater_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    relateeId: uuid("ratee_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    value: integer("value"),
    isHint: boolean("is_hint").notNull().default(false),
    hintedBy: uuid("hinted_by").references(() => profiles.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    primaryKey({ columns: [table.relatorId, table.relateeId] }),
    check("relations_no_self", sql`${table.relatorId} != ${table.relateeId}`),
    check("relations_value_range", sql`${table.value} IS NULL OR (${table.value} BETWEEN 1 AND 4)`),
    check(
      "relations_hint_state",
      sql`(NOT ${table.isHint} AND ${table.value} IS NOT NULL)
       OR (${table.isHint} AND ${table.value} IS NULL)`,
    ),
  ],
).enableRLS();

export const inviteHints = pgTable(
  "invite_hints",
  {
    inviteId: uuid("invite_id")
      .notNull()
      .references(() => invites.id, { onDelete: "cascade" }),
    relateeId: uuid("ratee_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.inviteId, table.relateeId] })],
).enableRLS();

// A row means attached. Detaching leaves the feature's data, so reattaching
// restores it. Keys missing from src/lib/program-features.ts are ignored.
export const programFeatures = pgTable(
  "program_features",
  {
    programId: uuid("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    featureKey: text("feature_key").notNull(),
    attachedAt: timestamp("attached_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.programId, table.featureKey] })],
).enableRLS();

// Written on first change; a missing row means visibility 'admins' and no
// prompt. `prompt` is markdown shown above the textarea.
export const messageBoxSettings = pgTable(
  "message_box_settings",
  {
    programId: uuid("program_id")
      .primaryKey()
      .references(() => programs.id, { onDelete: "cascade" }),
    visibility: text("visibility").notNull().default("admins"),
    prompt: text("prompt"),
  },
  (table) => [check("message_box_settings_visibility", sql`${table.visibility} IN ('members', 'admins')`)],
).enableRLS();

export const wishes = pgTable(
  "wishes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    // active | archived | fulfilled — mutually exclusive; enforced by check constraint below.
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check("wishes_status", sql`${table.status} IN ('active', 'archived', 'fulfilled')`),
    index("wishes_author_status_idx").on(table.authorId, table.status),
  ],
).enableRLS();

// Polymorphic reactions. One row per (reactable_type, reactable_id, author, emoji).
// reactable_type is the table name of the target resource (e.g. 'wishes').
// No FK on reactable_id — standard trade-off of a polymorphic join.
// Authors cannot react to their own content (enforced in the API layer).
export const reactions = pgTable(
  "reactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Table name of the target resource, e.g. 'wishes'.
    reactableType: text("reactable_type").notNull(),
    reactableId: uuid("reactable_id").notNull(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    // 'love' | 'me_too' | 'supportive' | 'help' — enforced by check constraint.
    emoji: text("emoji").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("reactions_target_author_emoji_key").on(table.reactableType, table.reactableId, table.authorId, table.emoji),
    check("reactions_emoji", sql`${table.emoji} IN ('love', 'me_too', 'supportive', 'help')`),
    index("reactions_target_idx").on(table.reactableType, table.reactableId),
  ],
).enableRLS();

// Polymorphic comments. One row per comment on any resource.
// commentable_type is the table name of the target resource (e.g. 'wishes').
// No FK on commentable_id — standard trade-off of a polymorphic join.
export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Table name of the target resource, e.g. 'wishes'.
    commentableType: text("commentable_type").notNull(),
    commentableId: uuid("commentable_id").notNull(),
    // Set on a reply (IV threads); deleting a comment deletes its replies.
    parentCommentId: uuid("parent_comment_id").references((): AnyPgColumn => comments.id, {
      onDelete: "cascade",
    }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("comments_target_created_idx").on(table.commentableType, table.commentableId, table.createdAt)],
).enableRLS();

// Messages left in a program's message box. Both FKs cascade: deleting a
// program or a member's account removes their messages with it.
export const messageBoxMessages = pgTable(
  "message_box_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Archived by an admin: hidden from the program page, restorable.
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [index("message_box_messages_program_created_idx").on(table.programId, table.createdAt)],
).enableRLS();

// One entry on the calendar (docs/design-events.md), optionally owned by a
// program. Owning an event does not invite anyone; event_invitees does.
// A program that owns events can't be deleted (RESTRICT); archive it.
// `status`: calendar sync skips 'draft'; a 'cancelled' event keeps its row
// so sync can send the cancellation. Whether it has happened is derived
// from ends_at.
// `visibility`, each tier including the one before:
// - 'invitees': people on the event's invitee list
// - 'program':  plus the owning program's current participants
// - 'web':      every IS Web member
// - 'public':   as 'web' in the app; marks that people outside the IS Web
//               were invited by other means
export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id").references(() => programs.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    // Markdown. Carries the app link or organizer contact, since invites
    // come from an unmonitored address.
    description: text("description"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    // IANA zone name (e.g. 'America/Los_Angeles') the organizer scheduled in:
    // the wall-clock time to hold across DST changes. Validated by the app.
    timeZone: text("time_zone").notNull(),
    // A place or a video-call URL.
    location: text("location"),
    status: text("status").notNull().default("draft"),
    visibility: text("visibility").notNull(),
    // Access keys for who can see the event (docs/design-access-control.md).
    // Replaces `visibility`, which stays until a contract migration drops it;
    // until then writers fill both.
    visibleTo: text("visible_to").array().notNull().default(sql`'{}'::text[]`),
    createdBy: uuid("created_by").references(() => profiles.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("events_program_starts_idx").on(table.programId, table.startsAt),
    check("events_ends_after_starts", sql`${table.endsAt} > ${table.startsAt}`),
    check("events_status", sql`${table.status} IN ('draft', 'published', 'cancelled')`),
    check("events_visibility", sql`${table.visibility} IN ('invitees', 'program', 'web', 'public')`),
    check(
      "events_program_visibility_has_program",
      sql`${table.visibility} != 'program' OR ${table.programId} IS NOT NULL`,
    ),
  ],
).enableRLS();

// Who an event invites. Each row names one profile, or one program, which
// stands for that program's current participants (profile_programs.left_at
// IS NULL), so people who join later are invited too. A person invited both
// ways is one attendee.
export const eventInvitees = pgTable(
  "event_invitees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    profileId: uuid("profile_id").references(() => profiles.id, { onDelete: "cascade" }),
    programId: uuid("program_id").references(() => programs.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Profile- and program-first, so each also serves "events inviting me".
    unique("event_invitees_profile_event_unique").on(table.profileId, table.eventId),
    unique("event_invitees_program_event_unique").on(table.programId, table.eventId),
    index("event_invitees_event_idx").on(table.eventId),
    check("event_invitees_one_target", sql`num_nonnulls(${table.profileId}, ${table.programId}) = 1`),
  ],
).enableRLS();

export {
  ivDecisions,
  ivDocuments,
  ivEntities,
  ivEntityMembers,
  ivEntityRelations,
  ivEntityVersions,
  ivEvents,
  ivProfileExtensions,
  ivTransactions,
} from "./iv/schema";

// ---- Mixer (docs/design-mixer.md) ----
// Admins run rounds that put a program's participants into small groups with
// no repeats. `mixer_pairings` is the only history store.

// A row makes the program a mixer.
export const mixerSettings = pgTable(
  "mixer_settings",
  {
    programId: uuid("program_id")
      .primaryKey()
      .references(() => programs.id, { onDelete: "cascade" }),
    defaultGroupSize: integer("default_group_size").notNull().default(2),
    cadence: text("cadence"),
  },
  (table) => [check("mixer_settings_group_size", sql`${table.defaultGroupSize} >= 2`)],
).enableRLS();

// Someone who can be put in a group: a member (profileId) or a record-only
// person from the imported history who has no app account (name).
export const mixerPeople = pgTable(
  "mixer_people",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: uuid("profile_id")
      .unique()
      .references(() => profiles.id, { onDelete: "cascade" }),
    name: text("name"),
  },
  (table) => [check("mixer_people_member_or_name", sql`(${table.profileId} IS NULL) != (${table.name} IS NULL)`)],
).enableRLS();

// Draft while committedAt is NULL. The display name is derived:
// "<program name> · <period> <year>". `period` is Q1–Q4, a month, or a day
// and month for imported one-off rounds.
export const mixerRounds = pgTable(
  "mixer_rounds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    period: text("period").notNull(),
    year: integer("year").notNull(),
    createdBy: uuid("created_by").references(() => profiles.id, { onDelete: "set null" }),
    committedAt: timestamp("committed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("mixer_rounds_program_period_year_key").on(table.programId, table.period, table.year)],
).enableRLS();

// Who is in for this round.
export const mixerRoundParticipants = pgTable(
  "mixer_round_participants",
  {
    roundId: uuid("round_id")
      .notNull()
      .references(() => mixerRounds.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => mixerPeople.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.roundId, table.personId] })],
).enableRLS();

// `notes` is about the whole group; a note about one pair goes on the pairing.
export const mixerGroups = pgTable(
  "mixer_groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roundId: uuid("round_id")
      .notNull()
      .references(() => mixerRounds.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    notes: text("notes"),
  },
  (table) => [index("mixer_groups_round_idx").on(table.roundId)],
).enableRLS();

export const mixerGroupMembers = pgTable(
  "mixer_group_members",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => mixerGroups.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => mixerPeople.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.groupId, table.personId] })],
).enableRLS();

// Written at commit, one row per pair in a group, with personA < personB so a
// pair has one row. Only met = true counts as a connection; a no-show pair
// stays free to be matched again.
export const mixerPairings = pgTable(
  "mixer_pairings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roundId: uuid("round_id")
      .notNull()
      .references(() => mixerRounds.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => mixerGroups.id, { onDelete: "cascade" }),
    personAId: uuid("person_a_id")
      .notNull()
      .references(() => mixerPeople.id, { onDelete: "cascade" }),
    personBId: uuid("person_b_id")
      .notNull()
      .references(() => mixerPeople.id, { onDelete: "cascade" }),
    met: boolean("met").notNull().default(true),
    notes: text("notes"),
  },
  (table) => [
    unique("mixer_pairings_round_pair_key").on(table.roundId, table.personAId, table.personBId),
    check("mixer_pairings_ordered", sql`${table.personAId} < ${table.personBId}`),
    index("mixer_pairings_person_a_idx").on(table.personAId),
    index("mixer_pairings_person_b_idx").on(table.personBId),
  ],
).enableRLS();
