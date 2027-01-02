ALTER TABLE "event"."events" ADD COLUMN "phase_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "event"."events" ADD COLUMN "active_phase" text;--> statement-breakpoint
ALTER TABLE "event"."events" ADD COLUMN "manual_phase" text;--> statement-breakpoint
ALTER TABLE "event"."events" ADD COLUMN "next_phase_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "events_phase_due_idx" ON "event"."events" USING btree ("next_phase_at") WHERE "event"."events"."next_phase_at" is not null;