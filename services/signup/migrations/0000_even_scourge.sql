-- 2026-12-25：成员记录从 event 服务拆给 signup。同库部署时把表连数据一起搬过来；
-- 新库（或分库部署的 signup 库）里没有旧表，直接建。本单元排在 event 之后执行。
CREATE SCHEMA "signup";
--> statement-breakpoint
DO $migration$
BEGIN
IF to_regclass('event.event_members') IS NOT NULL THEN
ALTER TABLE "event"."event_members" DROP CONSTRAINT IF EXISTS "event_members_event_id_events_id_fk";
ALTER TABLE "event"."event_members" SET SCHEMA "signup";
ELSE
CREATE TABLE "signup"."event_members" (
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"duties" text[] DEFAULT '{}'::text[] NOT NULL,
	"state" text NOT NULL,
	"joined_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_members_event_id_user_id_pk" PRIMARY KEY("event_id","user_id"),
	CONSTRAINT "event_members_role_check" CHECK ("signup"."event_members"."role" IN ('organizer','member')),
	CONSTRAINT "event_members_state_check" CHECK ("signup"."event_members"."state" IN ('active','pending','left','removed'))
);

CREATE INDEX "event_members_user_idx" ON "signup"."event_members" USING btree ("user_id");
END IF;
END
$migration$;
