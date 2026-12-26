CREATE TABLE "roster"."claim_reservations" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"attempt_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "roster"."claim_reservations" ADD CONSTRAINT "claim_reservations_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "roster"."entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "claim_reservations_user_idx" ON "roster"."claim_reservations" USING btree ("event_id","user_id");