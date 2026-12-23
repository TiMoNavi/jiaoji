CREATE TABLE "event_chat_edits" (
	"conversation_id" uuid PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"state" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "event_chat_edits" ("conversation_id", "event_id", "user_id", "state")
SELECT "id", "event_id", "user_id", "state" FROM "conversations"
WHERE "module" = 'event' AND "event_id" IS NOT NULL AND "state" IS NOT NULL;
