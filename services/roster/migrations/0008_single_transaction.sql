ALTER TABLE "roster"."entries" ADD COLUMN "legacy_admission_user_id" uuid;--> statement-breakpoint
-- 旧版可能已经写入成员，但还没确认名单归属。只保留同场同一行的原申请人，不能凭此直接认领。
UPDATE "roster"."entries" AS e
SET "legacy_admission_user_id" = r."user_id"
FROM "roster"."claim_reservations" AS r
WHERE e."event_id" = r."event_id" AND e."id" = r."entry_id"
  AND e."status" = 'unclaimed' AND e."claimed_by" IS NULL;--> statement-breakpoint
DROP TABLE "roster"."claim_reservations";--> statement-breakpoint
DROP TABLE "roster"."registration_checks";
