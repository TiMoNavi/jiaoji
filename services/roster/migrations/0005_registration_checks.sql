CREATE TABLE "roster"."registration_checks" (
	"token" uuid PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "registration_checks_event_idx" ON "roster"."registration_checks" USING btree ("event_id","until");