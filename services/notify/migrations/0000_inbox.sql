CREATE SCHEMA "notify";
--> statement-breakpoint
CREATE TABLE "notify"."delivery_queue" (
	"source_id" text PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"target_id" uuid NOT NULL,
	"version" bigint NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"recipient_ids" uuid[],
	"retry_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notify"."notifications" (
	"source_id" text NOT NULL,
	"event_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"target_id" uuid NOT NULL,
	"version" bigint NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient_id" uuid NOT NULL,
	"read_at" timestamp with time zone,
	CONSTRAINT "notifications_source_recipient" UNIQUE("source_id","recipient_id"),
	CONSTRAINT "notifications_target_version" UNIQUE("event_id","kind","target_id","version","recipient_id")
);
--> statement-breakpoint
CREATE INDEX "delivery_queue_due" ON "notify"."delivery_queue" USING btree ("retry_at","source_id");--> statement-breakpoint
CREATE INDEX "delivery_queue_event" ON "notify"."delivery_queue" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "notifications_inbox" ON "notify"."notifications" USING btree ("recipient_id","event_id","occurred_at","id");