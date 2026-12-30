ALTER TABLE "signup"."event_members" ADD COLUMN "has_joined" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- 尚未入场就被移出的申请也可能是 removed，不能据此补入场记录。
UPDATE "signup"."event_members" SET "has_joined" = true
WHERE "state" = 'active' OR "joined_at" IS NOT NULL;
