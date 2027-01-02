CREATE TABLE "roster"."registration_answers" (
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"answers" jsonb NOT NULL,
	"submission_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "registration_answers_event_id_user_id_version_pk" PRIMARY KEY("event_id","user_id","version")
);
--> statement-breakpoint
CREATE TABLE "roster"."registration_clearances" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"method" text NOT NULL,
	"application_id" uuid,
	CONSTRAINT "registration_clearances_manual_check" CHECK (("roster"."registration_clearances"."method" = 'student') = ("roster"."registration_clearances"."application_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "roster"."registration_forms" (
	"event_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"enabled" boolean NOT NULL,
	"questions" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "registration_forms_event_id_version_pk" PRIMARY KEY("event_id","version"),
	CONSTRAINT "registration_forms_version_check" CHECK ("roster"."registration_forms"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "roster"."registration_answers" ADD CONSTRAINT "registration_answers_form_fk" FOREIGN KEY ("event_id","version") REFERENCES "roster"."registration_forms"("event_id","version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roster"."registration_clearances" ADD CONSTRAINT "registration_clearances_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "roster"."entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roster"."registration_clearances" ADD CONSTRAINT "registration_clearances_application_fk" FOREIGN KEY ("application_id") REFERENCES "roster"."student_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "registration_answers_submission_idx" ON "roster"."registration_answers" USING btree ("event_id","user_id","submission_id");--> statement-breakpoint
CREATE INDEX "registration_answers_form_idx" ON "roster"."registration_answers" USING btree ("event_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "registration_clearances_user_idx" ON "roster"."registration_clearances" USING btree ("event_id","user_id");