CREATE TABLE "activity"."content_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"activity_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"target_kind" text NOT NULL,
	"reason" text NOT NULL,
	"reporter_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid,
	"decision_id" uuid,
	CONSTRAINT "report_submission" UNIQUE("event_id","reporter_id","request_id"),
	CONSTRAINT "report_resolution" UNIQUE("event_id","resolved_by","decision_id"),
	CONSTRAINT "report_kind" CHECK ("activity"."content_reports"."target_kind" IN ('team','project')),
	CONSTRAINT "report_status" CHECK (("activity"."content_reports"."status" = 'pending' AND "activity"."content_reports"."resolved_at" IS NULL AND "activity"."content_reports"."version" = 1) OR ("activity"."content_reports"."status" IN ('kept','hidden') AND "activity"."content_reports"."resolved_at" IS NOT NULL AND "activity"."content_reports"."version" = 2))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "one_outstanding_report" ON "activity"."content_reports" USING btree ("event_id","activity_id","target_id","reporter_id") WHERE "activity"."content_reports"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "reports_by_event" ON "activity"."content_reports" USING btree ("event_id","created_at","id");--> statement-breakpoint
CREATE INDEX "reports_by_reporter" ON "activity"."content_reports" USING btree ("reporter_id","event_id","created_at","id");