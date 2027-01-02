CREATE TABLE "activity"."activity_feedback" (
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"admission_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"opinion" text,
	"topic" text,
	CONSTRAINT "activity_feedback_event_id_user_id_pk" PRIMARY KEY("event_id","user_id"),
	CONSTRAINT "feedback_version" CHECK ("activity"."activity_feedback"."version" > 0),
	CONSTRAINT "feedback_opinion" CHECK ("activity"."activity_feedback"."opinion" IN ('again','okay','improve')),
	CONSTRAINT "feedback_topic" CHECK ("activity"."activity_feedback"."topic" IN ('process','venue','people'))
);
--> statement-breakpoint
CREATE TABLE "activity"."feedback_totals" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"again" integer DEFAULT 0 NOT NULL,
	"okay" integer DEFAULT 0 NOT NULL,
	"improve" integer DEFAULT 0 NOT NULL,
	"process" integer DEFAULT 0 NOT NULL,
	"venue" integer DEFAULT 0 NOT NULL,
	"people" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "feedback_nonnegative" CHECK (least("activity"."feedback_totals"."again","activity"."feedback_totals"."okay","activity"."feedback_totals"."improve","activity"."feedback_totals"."process","activity"."feedback_totals"."venue","activity"."feedback_totals"."people")>=0)
);
--> statement-breakpoint
CREATE INDEX "feedback_user_idx" ON "activity"."activity_feedback" USING btree ("user_id");