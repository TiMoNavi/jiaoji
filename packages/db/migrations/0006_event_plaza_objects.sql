-- 广场图片从“字节存库”改成“存对象存储”。0005 的图片只在本地联调库里存在过，字节搬不进对象存储，先清空。
DELETE FROM "event_post_images";--> statement-breakpoint
ALTER TABLE "event_post_images" ADD COLUMN "storage_key" text NOT NULL;--> statement-breakpoint
ALTER TABLE "event_posts" ADD COLUMN "kind" text DEFAULT 'post' NOT NULL;--> statement-breakpoint
ALTER TABLE "event_posts" ADD COLUMN "edited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "settings" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "event_post_images" DROP COLUMN "bytes";--> statement-breakpoint
ALTER TABLE "event_posts" ADD CONSTRAINT "event_posts_kind_check" CHECK ("event_posts"."kind" IN ('post','announcement'));