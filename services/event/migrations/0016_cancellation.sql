ALTER TABLE "event"."events" DROP CONSTRAINT "events_status_check";--> statement-breakpoint
ALTER TABLE "event"."events" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "event"."events" ADD COLUMN "cancellation_reason" text;--> statement-breakpoint
ALTER TABLE "event"."events" ADD COLUMN "change_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "event"."events" ADD CONSTRAINT "events_status_check" CHECK ("event"."events"."status" IN ('draft','published','cancelled'));