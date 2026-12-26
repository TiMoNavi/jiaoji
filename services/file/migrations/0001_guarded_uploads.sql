ALTER TABLE "file"."files" ADD COLUMN "admission_id" uuid;--> statement-breakpoint
ALTER TABLE "file"."files" ADD COLUMN "deadline" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "file"."files" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;