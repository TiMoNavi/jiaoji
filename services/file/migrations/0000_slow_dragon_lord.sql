CREATE SCHEMA "file";
--> statement-breakpoint
CREATE TABLE "file"."files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope" uuid NOT NULL,
	"slot" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"uploader_id" uuid NOT NULL,
	"team_name" text,
	"name" text NOT NULL,
	"size" integer NOT NULL,
	"storage_key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"superseded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "files_scope_idx" ON "file"."files" USING btree ("scope","slot");--> statement-breakpoint
CREATE INDEX "files_uploader_idx" ON "file"."files" USING btree ("uploader_id");