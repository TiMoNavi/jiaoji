CREATE SCHEMA "match";
--> statement-breakpoint
CREATE TABLE "match"."need_totals" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"total" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match"."needs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"admission_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"text" text NOT NULL,
	"visibility" text NOT NULL,
	"category" text,
	"expires_at" timestamp with time zone,
	"stopped_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "needs_request" UNIQUE("event_id","user_id","admission_id","request_id"),
	CONSTRAINT "needs_visibility" CHECK ("match"."needs"."visibility" in ('members','recommendation_only')),
	CONSTRAINT "needs_version" CHECK ("match"."needs"."version" > 0),
	CONSTRAINT "needs_text" CHECK (length(trim("match"."needs"."text")) between 1 and 300)
);
--> statement-breakpoint
CREATE INDEX "needs_user" ON "match"."needs" USING btree ("user_id");