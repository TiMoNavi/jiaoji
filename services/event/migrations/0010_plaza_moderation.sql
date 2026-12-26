CREATE TABLE "event"."event_post_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"reporter_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"decided_by" uuid,
	"decision_id" uuid,
	CONSTRAINT "event_reports_reason" CHECK ("event"."event_post_reports"."reason" in ('advertising','harassment','personal_data')),
	CONSTRAINT "event_reports_resolution" CHECK ((
      "event"."event_post_reports"."status"='pending' and "event"."event_post_reports"."version"=1 and "event"."event_post_reports"."resolved_at" is null
      and "event"."event_post_reports"."decided_by" is null and "event"."event_post_reports"."decision_id" is null
    ) or (
      "event"."event_post_reports"."status" in ('hidden','kept') and "event"."event_post_reports"."version"=2 and "event"."event_post_reports"."resolved_at" is not null
      and ("event"."event_post_reports"."decided_by" is null) = ("event"."event_post_reports"."decision_id" is null)
    ))
);
--> statement-breakpoint
ALTER TABLE "event"."event_posts" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "event"."event_posts" ADD COLUMN "hidden_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "event"."event_post_reports" ADD CONSTRAINT "event_post_reports_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "event"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "event_reports_submit" ON "event"."event_post_reports" USING btree ("event_id","reporter_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "event_reports_pending" ON "event"."event_post_reports" USING btree ("event_id","target_id","reporter_id") WHERE "event"."event_post_reports"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "event_reports_queue" ON "event"."event_post_reports" USING btree ("event_id","created_at","id");--> statement-breakpoint
ALTER TABLE "event"."event_posts" ADD CONSTRAINT "event_posts_version_check" CHECK ("event"."event_posts"."version" > 0);