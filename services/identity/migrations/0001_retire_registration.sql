-- 旧值保留在未映射的可空列中。业务查询、注册和更新不再引用，只有注销清理会置空。
ALTER TABLE "identity"."users" DROP CONSTRAINT "users_age_band_check";--> statement-breakpoint
ALTER TABLE "identity"."users" RENAME COLUMN "age_band" TO "retired_registration_value";--> statement-breakpoint
ALTER TABLE "identity"."users" ALTER COLUMN "retired_registration_value" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "identity"."users" ALTER COLUMN "retired_registration_value" DROP NOT NULL;
