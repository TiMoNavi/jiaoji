ALTER TABLE "signup"."event_members" DROP CONSTRAINT "event_members_state_check";--> statement-breakpoint
ALTER TABLE "signup"."event_members" ADD COLUMN "waitlisted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "signup"."event_members" ADD COLUMN "pending_decision" jsonb;--> statement-breakpoint
CREATE INDEX "event_members_queue_idx" ON "signup"."event_members" USING btree ("event_id","waitlisted_at","user_id") WHERE "signup"."event_members"."state" = 'waitlisted';--> statement-breakpoint
CREATE INDEX "event_members_decision_idx" ON "signup"."event_members" USING btree ("event_id") WHERE "signup"."event_members"."pending_decision" is not null;--> statement-breakpoint
ALTER TABLE "signup"."event_members" ADD CONSTRAINT "event_members_state_check" CHECK ("signup"."event_members"."state" IN ('active','pending','waitlisted','left','removed'));