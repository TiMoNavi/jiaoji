DROP INDEX "contact"."contact_daily_blank";--> statement-breakpoint
ALTER TABLE "contact"."contact_grants" ADD COLUMN "supplemented" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "contact"."contact_grants" SET "supplemented" = true
WHERE "via" = 'request' AND "initially_blank" AND coalesce("message", '') ~ '[^[:space:]]';--> statement-breakpoint
CREATE INDEX "contact_daily_requests" ON "contact"."contact_grants" USING btree ("requester_id","event_id","created_at") WHERE "contact"."contact_grants"."via" = 'request';