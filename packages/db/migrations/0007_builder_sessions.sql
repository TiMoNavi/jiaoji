CREATE TABLE "builder_sessions" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"event_id" uuid,
	"stage" text DEFAULT 'opening' NOT NULL,
	"cards" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"contact_opened" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "builder_sessions" ADD CONSTRAINT "builder_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;