CREATE TABLE "match"."feedback_totals" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"sections" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match"."meeting_feedback" (
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"admission_id" uuid NOT NULL,
	"grant_id" uuid NOT NULL,
	"recommended" boolean NOT NULL,
	"answer" text NOT NULL,
	CONSTRAINT "meeting_feedback_event_id_user_id_grant_id_pk" PRIMARY KEY("event_id","user_id","grant_id"),
	CONSTRAINT "meeting_feedback_answer" CHECK ("match"."meeting_feedback"."answer" in ('unknown','not_met','not_helpful','helpful'))
);
--> statement-breakpoint
CREATE TABLE "match"."sharing_feedback" (
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"admission_id" uuid NOT NULL,
	"willingness" text DEFAULT 'unknown' NOT NULL,
	"saved" boolean DEFAULT false NOT NULL,
	"copied" boolean DEFAULT false NOT NULL,
	"shared" boolean DEFAULT false NOT NULL,
	CONSTRAINT "sharing_feedback_event_id_user_id_admission_id_pk" PRIMARY KEY("event_id","user_id","admission_id"),
	CONSTRAINT "sharing_feedback_willingness" CHECK ("match"."sharing_feedback"."willingness" in ('unknown','yes','no'))
);
--> statement-breakpoint
CREATE INDEX "meeting_feedback_user" ON "match"."meeting_feedback" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sharing_feedback_user" ON "match"."sharing_feedback" USING btree ("user_id");