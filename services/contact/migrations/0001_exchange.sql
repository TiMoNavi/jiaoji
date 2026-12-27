ALTER TABLE "contact"."contact_grants" ADD COLUMN "recommendation_id" uuid;--> statement-breakpoint
ALTER TABLE "contact"."contact_grants" ADD COLUMN "request_id" uuid;--> statement-breakpoint
ALTER TABLE "contact"."contact_grants" ADD COLUMN "requester_admission_id" uuid;--> statement-breakpoint
ALTER TABLE "contact"."contact_grants" ADD COLUMN "target_admission_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "contact_request_replay" ON "contact"."contact_grants" USING btree ("requester_id","request_id") WHERE "contact"."contact_grants"."request_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "contact_pending_targets" ON "contact"."contact_grants" USING btree ("target_id","event_id") WHERE "contact"."contact_grants"."status" = 'pending' AND "contact"."contact_grants"."via" = 'request';