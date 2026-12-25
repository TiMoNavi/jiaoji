-- 2026-12-25：初步资料从 profile 服务拆出。同库部署时把表连数据一起搬过来；
-- 分库部署的 onboarding 库里没有旧表，直接建。本单元排在 profile 之前执行。
CREATE SCHEMA "onboarding";
--> statement-breakpoint
DO $migration$
BEGIN
IF to_regclass('profile.onboarding_profiles') IS NOT NULL THEN
ALTER TABLE "profile"."onboarding_profiles" SET SCHEMA "onboarding";
ELSE
CREATE TABLE "onboarding"."onboarding_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"completed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
END IF;
END
$migration$;
