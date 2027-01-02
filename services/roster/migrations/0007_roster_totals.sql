CREATE TABLE "roster"."roster_totals" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"total" integer NOT NULL,
	"claimed" integer NOT NULL,
	CONSTRAINT "roster_totals_counts" CHECK ("roster"."roster_totals"."total" > 0 AND "roster"."roster_totals"."claimed" BETWEEN 0 AND "roster"."roster_totals"."total")
);
