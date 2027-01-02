CREATE TABLE "contact"."introduction_totals" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"sent" integer NOT NULL,
	"accepted" integer NOT NULL,
	CONSTRAINT "introduction_counts_valid" CHECK ("contact"."introduction_totals"."accepted" >= 0 AND "contact"."introduction_totals"."sent" >= "contact"."introduction_totals"."accepted")
);
--> statement-breakpoint
CREATE INDEX "contact_retention_events" ON "contact"."contact_grants" USING btree ("event_id") WHERE "contact"."contact_grants"."event_id" IS NOT NULL;