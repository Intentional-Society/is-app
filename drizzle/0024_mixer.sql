CREATE TABLE "mixer_group_members" (
	"group_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	CONSTRAINT "mixer_group_members_group_id_person_id_pk" PRIMARY KEY("group_id","person_id")
);
--> statement-breakpoint
ALTER TABLE "mixer_group_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mixer_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"notes" text
);
--> statement-breakpoint
ALTER TABLE "mixer_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mixer_pairings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"person_a_id" uuid NOT NULL,
	"person_b_id" uuid NOT NULL,
	"met" boolean DEFAULT true NOT NULL,
	"notes" text,
	CONSTRAINT "mixer_pairings_round_pair_key" UNIQUE("round_id","person_a_id","person_b_id"),
	CONSTRAINT "mixer_pairings_ordered" CHECK ("mixer_pairings"."person_a_id" < "mixer_pairings"."person_b_id")
);
--> statement-breakpoint
ALTER TABLE "mixer_pairings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mixer_people" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid,
	"name" text,
	CONSTRAINT "mixer_people_profile_id_unique" UNIQUE("profile_id"),
	CONSTRAINT "mixer_people_member_or_name" CHECK (("mixer_people"."profile_id" IS NULL) != ("mixer_people"."name" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "mixer_people" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mixer_round_participants" (
	"round_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	CONSTRAINT "mixer_round_participants_round_id_person_id_pk" PRIMARY KEY("round_id","person_id")
);
--> statement-breakpoint
ALTER TABLE "mixer_round_participants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mixer_rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL,
	"period" text NOT NULL,
	"year" integer NOT NULL,
	"created_by" uuid,
	"committed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mixer_rounds_program_period_year_key" UNIQUE("program_id","period","year")
);
--> statement-breakpoint
ALTER TABLE "mixer_rounds" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mixer_settings" (
	"program_id" uuid PRIMARY KEY NOT NULL,
	"default_group_size" integer DEFAULT 2 NOT NULL,
	"cadence" text,
	CONSTRAINT "mixer_settings_group_size" CHECK ("mixer_settings"."default_group_size" >= 2)
);
--> statement-breakpoint
ALTER TABLE "mixer_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mixer_group_members" ADD CONSTRAINT "mixer_group_members_group_id_mixer_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."mixer_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mixer_group_members" ADD CONSTRAINT "mixer_group_members_person_id_mixer_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."mixer_people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mixer_groups" ADD CONSTRAINT "mixer_groups_round_id_mixer_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."mixer_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mixer_pairings" ADD CONSTRAINT "mixer_pairings_round_id_mixer_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."mixer_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mixer_pairings" ADD CONSTRAINT "mixer_pairings_group_id_mixer_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."mixer_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mixer_pairings" ADD CONSTRAINT "mixer_pairings_person_a_id_mixer_people_id_fk" FOREIGN KEY ("person_a_id") REFERENCES "public"."mixer_people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mixer_pairings" ADD CONSTRAINT "mixer_pairings_person_b_id_mixer_people_id_fk" FOREIGN KEY ("person_b_id") REFERENCES "public"."mixer_people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mixer_people" ADD CONSTRAINT "mixer_people_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mixer_round_participants" ADD CONSTRAINT "mixer_round_participants_round_id_mixer_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."mixer_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mixer_round_participants" ADD CONSTRAINT "mixer_round_participants_person_id_mixer_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."mixer_people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mixer_rounds" ADD CONSTRAINT "mixer_rounds_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mixer_rounds" ADD CONSTRAINT "mixer_rounds_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mixer_settings" ADD CONSTRAINT "mixer_settings_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mixer_groups_round_idx" ON "mixer_groups" USING btree ("round_id");--> statement-breakpoint
CREATE INDEX "mixer_pairings_person_a_idx" ON "mixer_pairings" USING btree ("person_a_id");--> statement-breakpoint
CREATE INDEX "mixer_pairings_person_b_idx" ON "mixer_pairings" USING btree ("person_b_id");