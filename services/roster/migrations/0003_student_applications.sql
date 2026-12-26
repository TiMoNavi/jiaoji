CREATE TABLE "roster"."student_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"entry_id" uuid,
	"user_id" uuid NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "roster"."student_applications" ADD CONSTRAINT "student_applications_event_id_rosters_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "roster"."rosters"("event_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roster"."student_applications" ADD CONSTRAINT "student_applications_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "roster"."entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "student_applications_entry_user_idx" ON "roster"."student_applications" USING btree ("entry_id","user_id");--> statement-breakpoint
CREATE INDEX "student_applications_event_user_idx" ON "roster"."student_applications" USING btree ("event_id","user_id");
--> statement-breakpoint
-- 已在等待人工核对的账号改为独立申请，保留提交时间，释放原来占住的名单行。
INSERT INTO "roster"."student_applications" ("event_id", "entry_id", "user_id", "submitted_at")
SELECT e."event_id", e."id", e."claimed_by", COALESCE(e."claimed_at", now())
FROM "roster"."entries" e
WHERE e."status" = 'awaiting' AND e."claimed_by" IS NOT NULL;
--> statement-breakpoint
UPDATE "roster"."entries"
SET "status" = 'unclaimed', "claimed_by" = NULL, "claimed_at" = NULL
WHERE "status" = 'awaiting';
