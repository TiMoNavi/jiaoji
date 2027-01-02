CREATE TABLE "event"."issued_invite_codes" (
	"code" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
-- 旧库只存当前邀请码。升级前已经换掉的码无法从活动记录还原。
INSERT INTO "event"."issued_invite_codes" ("code")
SELECT DISTINCT upper("invite_code") FROM "event"."events" WHERE "invite_code" IS NOT NULL;
