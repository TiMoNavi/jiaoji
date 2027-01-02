CREATE TABLE "event"."join_checks" (
	"token" uuid PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "event"."events" ADD COLUMN "latest_join" uuid;--> statement-breakpoint
ALTER TABLE "event"."join_checks" ADD CONSTRAINT "join_checks_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "event"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "join_checks_event_until" ON "event"."join_checks" USING btree ("event_id","until");