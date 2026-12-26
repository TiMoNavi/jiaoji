ALTER TABLE "event"."events" ADD COLUMN "template_id" text;--> statement-breakpoint
ALTER TABLE "event"."events" ADD COLUMN "setup_request" uuid;--> statement-breakpoint
ALTER TABLE "event"."events" ADD COLUMN "setup_source_id" uuid;--> statement-breakpoint
ALTER TABLE "event"."events" ADD COLUMN "setup_pending" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "events_setup_request_idx" ON "event"."events" USING btree ("created_by","setup_request");--> statement-breakpoint
CREATE UNIQUE INDEX "events_resume_copy_idx" ON "event"."events" USING btree ("created_by","setup_source_id") WHERE "event"."events"."setup_pending" AND "event"."events"."setup_request" IS NULL;--> statement-breakpoint
ALTER TABLE "event"."events" ADD CONSTRAINT "events_setup_draft" CHECK (NOT "event"."events"."setup_pending" OR "event"."events"."status" = 'draft');