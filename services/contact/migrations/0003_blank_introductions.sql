ALTER TABLE "contact"."contact_grants" ADD COLUMN "initially_blank" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "contact"."contact_grants" SET "initially_blank" = true
WHERE "event_id" IS NOT NULL AND "via" = 'request' AND coalesce("message", '') !~ '[^[:space:]]';--> statement-breakpoint
CREATE INDEX "contact_daily_blank" ON "contact"."contact_grants" USING btree ("requester_id","event_id","created_at") WHERE "contact"."contact_grants"."initially_blank" AND "contact"."contact_grants"."via" = 'request';
