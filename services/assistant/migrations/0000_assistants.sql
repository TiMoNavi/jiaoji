CREATE SCHEMA "assistant";
--> statement-breakpoint
CREATE TABLE "assistant"."assistants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"preset" text NOT NULL,
	"name" text NOT NULL,
	"instructions" text NOT NULL,
	"capabilities" text[] NOT NULL,
	"enabled" boolean NOT NULL,
	"version" integer NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "assistants_event_preset" UNIQUE("event_id","preset")
);
--> statement-breakpoint
CREATE TABLE "assistant"."capability_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assistant" text NOT NULL,
	"event_id" uuid,
	"conversation_id" text NOT NULL,
	"capability" text NOT NULL,
	"tool" text NOT NULL,
	"outcome" text NOT NULL,
	"duration_ms" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "capability_calls_event" ON "assistant"."capability_calls" USING btree ("event_id","created_at");