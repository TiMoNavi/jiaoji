-- 2026-12-24：活动板块从 event 服务拆出。同库部署时把两张表连数据一起搬过来；
-- 新库（或分库部署的 activity 库）里没有旧表，直接建。本单元排在 event 之前执行。
CREATE SCHEMA "activity";
--> statement-breakpoint
DO $migration$
BEGIN
IF to_regclass('event.activities') IS NOT NULL THEN
ALTER TABLE "event"."activities" DROP CONSTRAINT IF EXISTS "activities_event_id_events_id_fk";
ALTER TABLE "event"."activities" SET SCHEMA "activity";
ALTER TABLE "event"."activity_actions" SET SCHEMA "activity";
ELSE
CREATE TABLE "activity"."activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"kind_version" integer NOT NULL,
	"title" text NOT NULL,
	"config" jsonb NOT NULL,
	"links" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"state" jsonb NOT NULL,
	"open" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "activity"."activity_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"activity_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"action" text NOT NULL,
	"input" jsonb NOT NULL,
	"request_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activity_actions_request" UNIQUE("activity_id","actor_id","request_id")
);

ALTER TABLE "activity"."activity_actions" ADD CONSTRAINT "activity_actions_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "activity"."activities"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX "activities_event_idx" ON "activity"."activities" USING btree ("event_id","created_at");
END IF;
END
$migration$;
