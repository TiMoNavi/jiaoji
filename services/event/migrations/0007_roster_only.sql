ALTER TABLE "event"."events" DROP CONSTRAINT "events_join_policy_check";--> statement-breakpoint
ALTER TABLE "event"."events" ADD COLUMN "roster_change" uuid;--> statement-breakpoint
ALTER TABLE "event"."events" ADD COLUMN "roster_change_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "event"."events" ADD CONSTRAINT "events_join_policy_check" CHECK ("event"."events"."join_policy" IN ('open','approval','roster'));