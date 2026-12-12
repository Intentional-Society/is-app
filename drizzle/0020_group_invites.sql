ALTER TABLE "invites" DROP CONSTRAINT "invites_redemption_pair";--> statement-breakpoint
ALTER TABLE "invites" ADD COLUMN "multi_use" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "referred_by_invite" uuid;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_referred_by_invite_invites_id_fk" FOREIGN KEY ("referred_by_invite") REFERENCES "public"."invites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_redeemer_has_time" CHECK ("invites"."redeemed_by" IS NULL OR "invites"."redeemed_at" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_multi_use_shape" CHECK (NOT "invites"."multi_use" OR ("invites"."redeemed_at" IS NULL AND "invites"."creator_value" IS NULL));--> statement-breakpoint
-- Backfill: each invited member's most recent redemption.
UPDATE "profiles" p SET "referred_by_invite" = latest.id
FROM (
  SELECT DISTINCT ON ("redeemed_by") "redeemed_by", "id"
  FROM "invites"
  WHERE "redeemed_by" IS NOT NULL
  ORDER BY "redeemed_by", "redeemed_at" DESC
) latest
WHERE p.id = latest.redeemed_by;
