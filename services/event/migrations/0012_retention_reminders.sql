ALTER TABLE "event"."events" ADD COLUMN "retention_revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "event"."events" ADD COLUMN "reminder_stage" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "event"."events" ADD CONSTRAINT "events_reminder_stage_check" CHECK ("event"."events"."reminder_stage" BETWEEN 0 AND 3);