CREATE TABLE "iv_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid NOT NULL,
	"parent_comment_id" uuid,
	"author_id" uuid NOT NULL,
	"body" text NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "iv_comments_target_type" CHECK ("iv_comments"."target_type" IN ('entity', 'session', 'document', 'decision'))
);
--> statement-breakpoint
ALTER TABLE "iv_comments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "iv_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL,
	"summary" text NOT NULL,
	"rationale" text,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	"session_id" uuid,
	"tagged_entity_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"participant_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"visibility" text DEFAULT 'iv_internal' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "iv_decisions_visibility" CHECK ("iv_decisions"."visibility" IN ('private', 'members_only', 'iv_internal', 'is_web_public', 'public'))
);
--> statement-breakpoint
ALTER TABLE "iv_decisions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "iv_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"doc_type" text DEFAULT 'note' NOT NULL,
	"markdown_content" text DEFAULT '' NOT NULL,
	"external_url" text,
	"storage_path" text,
	"visibility" text DEFAULT 'iv_internal' NOT NULL,
	"allowed_entity_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"tagged_entity_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"session_id" uuid,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "iv_documents_type" CHECK ("iv_documents"."doc_type" IN ('meeting_transcript', 'meeting_summary', 'pitch_deck', 'article_link', 'uploaded_file', 'note', 'story')),
	CONSTRAINT "iv_documents_visibility" CHECK ("iv_documents"."visibility" IN ('private', 'entity_restricted', 'iv_internal', 'is_web_public', 'public'))
);
--> statement-breakpoint
ALTER TABLE "iv_documents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "iv_entities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"subtitle_or_thesis" text,
	"body_markdown" text DEFAULT '' NOT NULL,
	"cover_image_url" text,
	"theme_color" text,
	"stage" text DEFAULT 'idea' NOT NULL,
	"affiliation" text DEFAULT 'internal_iv' NOT NULL,
	"visibility" text DEFAULT 'iv_internal' NOT NULL,
	"widgets" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" uuid,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "iv_entities_type" CHECK ("iv_entities"."entity_type" IN ('fund', 'venture', 'org')),
	CONSTRAINT "iv_entities_stage" CHECK ("iv_entities"."stage" IN ('idea', 'proposal', 'active', 'closed')),
	CONSTRAINT "iv_entities_affiliation" CHECK ("iv_entities"."affiliation" IN ('internal_iv', 'external_peripheral')),
	CONSTRAINT "iv_entities_visibility" CHECK ("iv_entities"."visibility" IN ('private', 'members_only', 'iv_internal', 'is_web_public', 'public'))
);
--> statement-breakpoint
ALTER TABLE "iv_entities" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "iv_entity_members" (
	"entity_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "iv_entity_members_entity_id_profile_id_pk" PRIMARY KEY("entity_id","profile_id"),
	CONSTRAINT "iv_entity_members_role" CHECK ("iv_entity_members"."role" IN ('owner', 'co_host', 'member', 'contributor'))
);
--> statement-breakpoint
ALTER TABLE "iv_entity_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "iv_entity_relations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_entity_id" uuid NOT NULL,
	"target_entity_id" uuid NOT NULL,
	"relation_type" text NOT NULL,
	"amount" numeric(14, 2),
	"status" text DEFAULT 'pending' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "iv_entity_relations_no_self" CHECK ("iv_entity_relations"."source_entity_id" != "iv_entity_relations"."target_entity_id"),
	CONSTRAINT "iv_entity_relations_type" CHECK ("iv_entity_relations"."relation_type" IN ('funded_by', 'proposed_to', 'sub_project_of', 'partners_with')),
	CONSTRAINT "iv_entity_relations_status" CHECK ("iv_entity_relations"."status" IN ('pending', 'approved', 'active', 'completed', 'rejected'))
);
--> statement-breakpoint
ALTER TABLE "iv_entity_relations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "iv_entity_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"edited_by" uuid,
	"body_markdown" text NOT NULL,
	"widgets" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "iv_entity_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "iv_profile_extensions" (
	"profile_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"iv_role" text DEFAULT 'member' NOT NULL,
	"headline" text,
	"dashboard_config" jsonb DEFAULT '{"widgets":[]}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "iv_profile_extensions_profile_id_program_id_pk" PRIMARY KEY("profile_id","program_id"),
	CONSTRAINT "iv_profile_extensions_role" CHECK ("iv_profile_extensions"."iv_role" IN ('member', 'admin'))
);
--> statement-breakpoint
ALTER TABLE "iv_profile_extensions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "iv_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL,
	"external_event_id" uuid,
	"title" text NOT NULL,
	"description" text,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"location_or_url" text,
	"visibility" text DEFAULT 'iv_internal' NOT NULL,
	"miro_board_url" text,
	"shared_notes_url" text,
	"minutes_markdown" text,
	"recording_url" text,
	"host_id" uuid,
	"tagged_entity_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "iv_sessions_visibility" CHECK ("iv_sessions"."visibility" IN ('private', 'members_only', 'iv_internal', 'is_web_public', 'public'))
);
--> statement-breakpoint
ALTER TABLE "iv_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "iv_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL,
	"transaction_type" text NOT NULL,
	"is_physical_movement" boolean DEFAULT false NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"custodial_account_label" text,
	"steward_id" uuid,
	"source_profile_id" uuid,
	"source_entity_id" uuid,
	"target_entity_id" uuid,
	"notes" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "iv_transactions_type" CHECK ("iv_transactions"."transaction_type" IN ('inflow_donation', 'conceptual_allocation', 'disbursement', 'return_unspent', 'physical_transfer'))
);
--> statement-breakpoint
ALTER TABLE "iv_transactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "iv_comments" ADD CONSTRAINT "iv_comments_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_comments" ADD CONSTRAINT "iv_comments_parent_comment_id_iv_comments_id_fk" FOREIGN KEY ("parent_comment_id") REFERENCES "public"."iv_comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_comments" ADD CONSTRAINT "iv_comments_author_id_profiles_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_decisions" ADD CONSTRAINT "iv_decisions_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_decisions" ADD CONSTRAINT "iv_decisions_session_id_iv_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."iv_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_decisions" ADD CONSTRAINT "iv_decisions_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_documents" ADD CONSTRAINT "iv_documents_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_documents" ADD CONSTRAINT "iv_documents_session_id_iv_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."iv_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_documents" ADD CONSTRAINT "iv_documents_uploaded_by_profiles_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_entities" ADD CONSTRAINT "iv_entities_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_entities" ADD CONSTRAINT "iv_entities_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_entity_members" ADD CONSTRAINT "iv_entity_members_entity_id_iv_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."iv_entities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_entity_members" ADD CONSTRAINT "iv_entity_members_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_entity_relations" ADD CONSTRAINT "iv_entity_relations_source_entity_id_iv_entities_id_fk" FOREIGN KEY ("source_entity_id") REFERENCES "public"."iv_entities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_entity_relations" ADD CONSTRAINT "iv_entity_relations_target_entity_id_iv_entities_id_fk" FOREIGN KEY ("target_entity_id") REFERENCES "public"."iv_entities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_entity_versions" ADD CONSTRAINT "iv_entity_versions_entity_id_iv_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."iv_entities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_entity_versions" ADD CONSTRAINT "iv_entity_versions_edited_by_profiles_id_fk" FOREIGN KEY ("edited_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_profile_extensions" ADD CONSTRAINT "iv_profile_extensions_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_profile_extensions" ADD CONSTRAINT "iv_profile_extensions_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_sessions" ADD CONSTRAINT "iv_sessions_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_sessions" ADD CONSTRAINT "iv_sessions_host_id_profiles_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_transactions" ADD CONSTRAINT "iv_transactions_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_transactions" ADD CONSTRAINT "iv_transactions_steward_id_profiles_id_fk" FOREIGN KEY ("steward_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_transactions" ADD CONSTRAINT "iv_transactions_source_profile_id_profiles_id_fk" FOREIGN KEY ("source_profile_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_transactions" ADD CONSTRAINT "iv_transactions_source_entity_id_iv_entities_id_fk" FOREIGN KEY ("source_entity_id") REFERENCES "public"."iv_entities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_transactions" ADD CONSTRAINT "iv_transactions_target_entity_id_iv_entities_id_fk" FOREIGN KEY ("target_entity_id") REFERENCES "public"."iv_entities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iv_transactions" ADD CONSTRAINT "iv_transactions_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "iv_comments_target_idx" ON "iv_comments" USING btree ("program_id","target_type","target_id","created_at");--> statement-breakpoint
CREATE INDEX "iv_decisions_program_decided_idx" ON "iv_decisions" USING btree ("program_id","decided_at");--> statement-breakpoint
CREATE INDEX "iv_decisions_session_idx" ON "iv_decisions" USING btree ("session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "iv_documents_program_slug_uidx" ON "iv_documents" USING btree ("program_id","slug");--> statement-breakpoint
CREATE INDEX "iv_documents_program_type_idx" ON "iv_documents" USING btree ("program_id","doc_type");--> statement-breakpoint
CREATE UNIQUE INDEX "iv_entities_program_slug_uidx" ON "iv_entities" USING btree ("program_id","slug");--> statement-breakpoint
CREATE INDEX "iv_entities_program_type_stage_idx" ON "iv_entities" USING btree ("program_id","entity_type","stage");--> statement-breakpoint
CREATE INDEX "iv_entities_visibility_idx" ON "iv_entities" USING btree ("visibility");--> statement-breakpoint
CREATE INDEX "iv_entity_members_profile_idx" ON "iv_entity_members" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "iv_entity_relations_source_idx" ON "iv_entity_relations" USING btree ("source_entity_id");--> statement-breakpoint
CREATE INDEX "iv_entity_relations_target_idx" ON "iv_entity_relations" USING btree ("target_entity_id");--> statement-breakpoint
CREATE INDEX "iv_entity_versions_entity_created_idx" ON "iv_entity_versions" USING btree ("entity_id","created_at");--> statement-breakpoint
CREATE INDEX "iv_profile_extensions_program_idx" ON "iv_profile_extensions" USING btree ("program_id");--> statement-breakpoint
CREATE INDEX "iv_sessions_program_starts_idx" ON "iv_sessions" USING btree ("program_id","starts_at");--> statement-breakpoint
CREATE INDEX "iv_transactions_program_occurred_idx" ON "iv_transactions" USING btree ("program_id","occurred_at");--> statement-breakpoint
CREATE INDEX "iv_transactions_target_idx" ON "iv_transactions" USING btree ("target_entity_id");