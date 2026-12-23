-- 手写迁移：按服务分 schema（13 第 6 节）。只搬表、删跨服务外键，不重建任何表，数据原样保留。
-- 索引、约束、自增序列和已有的授权随表一起搬走。迁移后要重跑 roles 脚本。
ALTER TABLE "public"."onboarding_profiles" DROP CONSTRAINT "onboarding_profiles_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."builder_sessions" DROP CONSTRAINT "builder_sessions_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."facts" DROP CONSTRAINT "facts_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."layouts" DROP CONSTRAINT "layouts_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."profile_heads" DROP CONSTRAINT "profile_heads_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."publications" DROP CONSTRAINT "publications_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."materials" DROP CONSTRAINT "materials_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."contact_channels" DROP CONSTRAINT "contact_channels_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."contact_qr_codes" DROP CONSTRAINT "contact_qr_codes_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."event_members" DROP CONSTRAINT "event_members_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."event_post_comments" DROP CONSTRAINT "event_post_comments_author_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."event_post_images" DROP CONSTRAINT "event_post_images_uploader_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."event_post_likes" DROP CONSTRAINT "event_post_likes_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."event_posts" DROP CONSTRAINT "event_posts_author_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."events" DROP CONSTRAINT "events_created_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "public"."profile_snapshots" DROP CONSTRAINT "profile_snapshots_user_id_users_id_fk";
--> statement-breakpoint
CREATE SCHEMA "identity";
--> statement-breakpoint
CREATE SCHEMA "profile";
--> statement-breakpoint
CREATE SCHEMA "event";
--> statement-breakpoint
CREATE SCHEMA "material";
--> statement-breakpoint
CREATE SCHEMA "contact";
--> statement-breakpoint
CREATE SCHEMA "agent";
--> statement-breakpoint
CREATE SCHEMA "shared";
--> statement-breakpoint
ALTER TABLE "public"."agent_runs" SET SCHEMA "agent";
--> statement-breakpoint
ALTER TABLE "public"."conversations" SET SCHEMA "agent";
--> statement-breakpoint
ALTER TABLE "public"."messages" SET SCHEMA "agent";
--> statement-breakpoint
ALTER TABLE "public"."tool_calls" SET SCHEMA "agent";
--> statement-breakpoint
ALTER TABLE "public"."contact_access_log" SET SCHEMA "contact";
--> statement-breakpoint
ALTER TABLE "public"."contact_channels" SET SCHEMA "contact";
--> statement-breakpoint
ALTER TABLE "public"."contact_grants" SET SCHEMA "contact";
--> statement-breakpoint
ALTER TABLE "public"."contact_qr_codes" SET SCHEMA "contact";
--> statement-breakpoint
ALTER TABLE "public"."event_chat_edits" SET SCHEMA "event";
--> statement-breakpoint
ALTER TABLE "public"."event_members" SET SCHEMA "event";
--> statement-breakpoint
ALTER TABLE "public"."event_post_comments" SET SCHEMA "event";
--> statement-breakpoint
ALTER TABLE "public"."event_post_images" SET SCHEMA "event";
--> statement-breakpoint
ALTER TABLE "public"."event_post_likes" SET SCHEMA "event";
--> statement-breakpoint
ALTER TABLE "public"."event_posts" SET SCHEMA "event";
--> statement-breakpoint
ALTER TABLE "public"."event_profiles" SET SCHEMA "event";
--> statement-breakpoint
ALTER TABLE "public"."events" SET SCHEMA "event";
--> statement-breakpoint
ALTER TABLE "public"."consents" SET SCHEMA "identity";
--> statement-breakpoint
ALTER TABLE "public"."handle_redirects" SET SCHEMA "identity";
--> statement-breakpoint
ALTER TABLE "public"."identities" SET SCHEMA "identity";
--> statement-breakpoint
ALTER TABLE "public"."identity_flows" SET SCHEMA "identity";
--> statement-breakpoint
ALTER TABLE "public"."identity_rate_limits" SET SCHEMA "identity";
--> statement-breakpoint
ALTER TABLE "public"."identity_sessions" SET SCHEMA "identity";
--> statement-breakpoint
ALTER TABLE "public"."user_avatars" SET SCHEMA "identity";
--> statement-breakpoint
ALTER TABLE "public"."users" SET SCHEMA "identity";
--> statement-breakpoint
ALTER TABLE "public"."link_snapshots" SET SCHEMA "material";
--> statement-breakpoint
ALTER TABLE "public"."material_chunks" SET SCHEMA "material";
--> statement-breakpoint
ALTER TABLE "public"."material_redactions" SET SCHEMA "material";
--> statement-breakpoint
ALTER TABLE "public"."materials" SET SCHEMA "material";
--> statement-breakpoint
ALTER TABLE "public"."media" SET SCHEMA "material";
--> statement-breakpoint
ALTER TABLE "public"."builder_sessions" SET SCHEMA "profile";
--> statement-breakpoint
ALTER TABLE "public"."fact_revisions" SET SCHEMA "profile";
--> statement-breakpoint
ALTER TABLE "public"."facts" SET SCHEMA "profile";
--> statement-breakpoint
ALTER TABLE "public"."layouts" SET SCHEMA "profile";
--> statement-breakpoint
ALTER TABLE "public"."onboarding_profiles" SET SCHEMA "profile";
--> statement-breakpoint
ALTER TABLE "public"."profile_heads" SET SCHEMA "profile";
--> statement-breakpoint
ALTER TABLE "public"."profile_snapshots" SET SCHEMA "profile";
--> statement-breakpoint
ALTER TABLE "public"."publications" SET SCHEMA "profile";
--> statement-breakpoint
ALTER TABLE "public"."outbox" SET SCHEMA "shared";
--> statement-breakpoint
ALTER TABLE "public"."processed_events" SET SCHEMA "shared";
