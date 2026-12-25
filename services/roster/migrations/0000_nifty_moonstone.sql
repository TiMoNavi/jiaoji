CREATE SCHEMA "roster";
--> statement-breakpoint
CREATE TABLE "roster"."access_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"action" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roster"."entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"identity_key" text NOT NULL,
	"student_id" text,
	"phone_digest" text,
	"phone_tail" text,
	"email_digest" text,
	"code_digest" text,
	"link_digest" text,
	"duties" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"prefill" jsonb NOT NULL,
	"status" text DEFAULT 'unclaimed' NOT NULL,
	"claimed_by" uuid,
	"claimed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "roster"."rosters" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"methods" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "entries_identity_idx" ON "roster"."entries" USING btree ("event_id","identity_key");--> statement-breakpoint
CREATE INDEX "entries_claimed_idx" ON "roster"."entries" USING btree ("claimed_by");