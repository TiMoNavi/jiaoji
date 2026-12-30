DROP INDEX "event"."event_post_images_event_idx";--> statement-breakpoint
DROP INDEX "event"."event_reports_queue";--> statement-breakpoint
DROP INDEX "event"."event_posts_event_idx";--> statement-breakpoint
ALTER TABLE "event"."event_post_images" ADD COLUMN "instance_id" uuid DEFAULT '2a29023a-c231-42d8-945e-c3d092d08a5d' NOT NULL;--> statement-breakpoint
ALTER TABLE "event"."event_post_reports" ADD COLUMN "instance_id" uuid DEFAULT '2a29023a-c231-42d8-945e-c3d092d08a5d' NOT NULL;--> statement-breakpoint
ALTER TABLE "event"."event_posts" ADD COLUMN "instance_id" uuid DEFAULT '2a29023a-c231-42d8-945e-c3d092d08a5d' NOT NULL;--> statement-breakpoint
ALTER TABLE "event"."events" ADD COLUMN "retired_widget_ids" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
CREATE INDEX "event_post_images_event_idx" ON "event"."event_post_images" USING btree ("event_id","instance_id","created_at");--> statement-breakpoint
CREATE INDEX "event_reports_queue" ON "event"."event_post_reports" USING btree ("event_id","instance_id","created_at","id");--> statement-breakpoint
CREATE INDEX "event_posts_event_idx" ON "event"."event_posts" USING btree ("event_id","instance_id","pinned","created_at");