CREATE TABLE "file"."profile_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"material_id" uuid NOT NULL,
	"purpose" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX "profile_media_owner_idx" ON "file"."profile_media" USING btree ("user_id");