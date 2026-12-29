DROP TABLE "event"."join_checks";--> statement-breakpoint
ALTER TABLE "event"."events" DROP COLUMN "roster_change";--> statement-breakpoint
ALTER TABLE "event"."events" DROP COLUMN "latest_join";--> statement-breakpoint
ALTER TABLE "event"."events" DROP COLUMN "roster_change_until";
