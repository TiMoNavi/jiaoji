-- 0009 创建的原表在 0013 移入 contact，原主键名不变。原地换主键，保留表的授权。
ALTER TABLE "contact"."contact_qr_codes" DROP CONSTRAINT "contact_qr_codes_pkey";--> statement-breakpoint
ALTER TABLE "contact"."contact_qr_codes" ADD COLUMN "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "contact"."contact_qr_codes" ADD COLUMN "kind" text;--> statement-breakpoint
ALTER TABLE "contact"."contact_qr_codes" ADD COLUMN "bytes" "bytea";--> statement-breakpoint
ALTER TABLE "contact"."contact_qr_codes" ADD COLUMN "encrypted" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "contact"."contact_qr_codes" ADD COLUMN "audience" "contact_audience";--> statement-breakpoint
-- 原行保留第一张，双图时分出第二行。旧上传承诺仅本人保存，不能沿用新上传的默认受众。
UPDATE "contact"."contact_qr_codes"
SET kind = CASE WHEN wechat IS NOT NULL THEN 'wechat' ELSE 'social' END,
    bytes = COALESCE(wechat, social), encrypted = false, audience = NULL
WHERE wechat IS NOT NULL OR social IS NOT NULL;--> statement-breakpoint
INSERT INTO "contact"."contact_qr_codes" (user_id, kind, bytes, encrypted, audience)
SELECT user_id, 'social', social, false, NULL FROM "contact"."contact_qr_codes"
WHERE wechat IS NOT NULL AND social IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "contact_qr_user_kind" ON "contact"."contact_qr_codes" USING btree ("user_id","kind");--> statement-breakpoint
-- 移除旧列之前逐项核对归属、字节和授权。任一项不符则整次迁移失败。
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM contact.contact_qr_codes AS prior
    CROSS JOIN LATERAL (VALUES ('wechat', prior.wechat), ('social', prior.social)) AS old(kind, content)
    LEFT JOIN contact.contact_qr_codes AS item ON item.user_id = prior.user_id AND item.kind = old.kind
    WHERE old.content IS NOT NULL
      AND (item.bytes IS DISTINCT FROM old.content OR item.audience IS NOT NULL OR item.encrypted)
  ) THEN
    RAISE EXCEPTION 'contact image migration verification failed';
  END IF;
END
$migration$;--> statement-breakpoint
-- 两个旧字段均为空时没有图片条目。
DELETE FROM "contact"."contact_qr_codes" WHERE kind IS NULL AND wechat IS NULL AND social IS NULL;--> statement-breakpoint
ALTER TABLE "contact"."contact_qr_codes" ALTER COLUMN "kind" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "contact"."contact_qr_codes" ALTER COLUMN "bytes" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "contact"."contact_qr_codes" DROP COLUMN "wechat";--> statement-breakpoint
ALTER TABLE "contact"."contact_qr_codes" DROP COLUMN "social";--> statement-breakpoint
ALTER TABLE "contact"."contact_qr_codes" DROP COLUMN "wechat_audience";--> statement-breakpoint
ALTER TABLE "contact"."contact_qr_codes" DROP COLUMN "social_audience";--> statement-breakpoint
ALTER TABLE "contact"."contact_qr_codes" ADD CONSTRAINT "contact_qr_audience" CHECK ("contact"."contact_qr_codes"."audience" IS NULL OR "contact"."contact_qr_codes"."audience" <> 'public');--> statement-breakpoint
ALTER TABLE "contact"."contact_qr_codes" ADD CONSTRAINT "contact_qr_legacy" CHECK ("contact"."contact_qr_codes"."encrypted" OR "contact"."contact_qr_codes"."audience" IS NULL);
