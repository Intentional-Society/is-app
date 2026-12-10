ALTER TABLE "profiles" ADD COLUMN "active_wish_count" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE "profiles" SET "active_wish_count" = (
  SELECT count(*) FROM "wishes"
  WHERE "wishes"."author_id" = "profiles"."id" AND "wishes"."status" = 'active'
);