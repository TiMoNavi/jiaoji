ALTER TABLE "signup"."event_members" ADD COLUMN "first_decision_version" integer;--> statement-breakpoint
-- 原待审核申请尚未作决定。只为这一种状态补齐本次申请边界。
UPDATE "signup"."event_members" SET "first_decision_version" = "decision_revision" + 1 WHERE "state" = 'pending';
