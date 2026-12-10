-- 基线迁移（任务 00，2026-12-10）。扩展由人工添加在开头：citext 用于 handle，vector 供推荐模块使用。
CREATE EXTENSION IF NOT EXISTS citext;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TYPE "public"."audience" AS ENUM('public', 'members', 'event', 'connected', 'owner');--> statement-breakpoint
CREATE TYPE "public"."contact_audience" AS ENUM('public', 'event', 'connected', 'owner');--> statement-breakpoint
CREATE TABLE "consents" (
	"user_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"policy_version" text NOT NULL,
	"granted_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "consents_user_id_purpose_policy_version_pk" PRIMARY KEY("user_id","purpose","policy_version")
);
--> statement-breakpoint
CREATE TABLE "identities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"subject" text NOT NULL,
	"union_id" text,
	"verified_at" timestamp with time zone,
	CONSTRAINT "identities_provider_subject_key" UNIQUE("provider","subject")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"handle" "citext",
	"display_name" text NOT NULL,
	"age_band" text DEFAULT 'unknown' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_handle_unique" UNIQUE("handle"),
	CONSTRAINT "users_age_band_check" CHECK ("users"."age_band" IN ('under14','14to17','adult','unknown')),
	CONSTRAINT "users_status_check" CHECK ("users"."status" IN ('active','suspended','deleting'))
);
--> statement-breakpoint
CREATE TABLE "fact_revisions" (
	"fact_id" text NOT NULL,
	"rev" integer NOT NULL,
	"text" text,
	"data" jsonb,
	"audience" "audience",
	"ai_use" text[],
	"actor" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fact_revisions_fact_id_rev_pk" PRIMARY KEY("fact_id","rev")
);
--> statement-breakpoint
CREATE TABLE "facts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"block_type" text NOT NULL,
	"text" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"audience" "audience" DEFAULT 'public' NOT NULL,
	"ai_use" text[] DEFAULT '{build,match_rank,match_cite}'::text[] NOT NULL,
	"event_id" uuid,
	"source_kind" text NOT NULL,
	"source_ref" jsonb,
	"status" text DEFAULT 'draft' NOT NULL,
	"rev" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "facts_id_format" CHECK ("facts"."id" ~ '^f_[2-9A-HJ-NP-Za-km-np-z]{8}$'),
	CONSTRAINT "facts_text_length" CHECK (char_length("facts"."text") BETWEEN 1 AND 500),
	CONSTRAINT "facts_status_check" CHECK ("facts"."status" IN ('draft','confirmed','withdrawn')),
	CONSTRAINT "facts_ai_use_check" CHECK ("facts"."ai_use" <@ ARRAY['build','match_rank','match_cite']::text[]),
	CONSTRAINT "facts_source_kind_check" CHECK ("facts"."source_kind" IN ('interview','file','link','photo','assessment','user_edit'))
);
--> statement-breakpoint
CREATE TABLE "layouts" (
	"user_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"rev" integer NOT NULL,
	"template" text NOT NULL,
	"theme" jsonb NOT NULL,
	"tree" jsonb NOT NULL,
	"actor" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "layouts_user_id_scope_rev_pk" PRIMARY KEY("user_id","scope","rev")
);
--> statement-breakpoint
CREATE TABLE "profile_heads" (
	"user_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"draft_layout_rev" integer,
	"published_pub_no" integer,
	CONSTRAINT "profile_heads_user_id_scope_pk" PRIMARY KEY("user_id","scope")
);
--> statement-breakpoint
CREATE TABLE "publications" (
	"user_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"pub_no" integer NOT NULL,
	"layout_rev" integer NOT NULL,
	"fact_revs" jsonb NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "publications_user_id_scope_pub_no_pk" PRIMARY KEY("user_id","scope","pub_no")
);
--> statement-breakpoint
CREATE TABLE "link_snapshots" (
	"url_norm" text PRIMARY KEY NOT NULL,
	"fetched_at" timestamp with time zone,
	"http_status" integer,
	"content_hash" "bytea",
	"og" jsonb,
	"markdown_key" text,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "material_chunks" (
	"material_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"locator" jsonb,
	"text" text,
	CONSTRAINT "material_chunks_material_id_seq_pk" PRIMARY KEY("material_id","seq")
);
--> statement-breakpoint
CREATE TABLE "material_redactions" (
	"material_id" uuid NOT NULL,
	"placeholder" text NOT NULL,
	"kind" text NOT NULL,
	"value_ciphertext" "bytea"
);
--> statement-breakpoint
CREATE TABLE "materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"title" text,
	"mime" text,
	"size_bytes" bigint,
	"sha256" "bytea",
	"storage_key" text,
	"url" text,
	"platform" text,
	"verification" text,
	"audience" "audience" DEFAULT 'owner' NOT NULL,
	"ai_use" text[] DEFAULT '{build}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"withdrawn_at" timestamp with time zone,
	CONSTRAINT "materials_kind_check" CHECK ("materials"."kind" IN ('file','link','photo')),
	CONSTRAINT "materials_status_check" CHECK ("materials"."status" IN ('uploaded','scanning','parsing','ready','failed','withdrawn'))
);
--> statement-breakpoint
CREATE TABLE "media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"material_id" uuid,
	"variants" jsonb,
	"width" integer,
	"height" integer,
	"caption" text,
	"alt" text,
	"face_count" integer,
	"moderation" text
);
--> statement-breakpoint
CREATE TABLE "contact_access_log" (
	"viewer_id" uuid,
	"owner_id" uuid,
	"channel_id" uuid,
	"context" text,
	"at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "contact_channels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"label" text,
	"value_ciphertext" "bytea",
	"media_id" uuid,
	"audience" "contact_audience" NOT NULL,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "contact_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requester_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"event_id" uuid,
	"message" text,
	"via" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "agent_runs" (
	"run_id" uuid PRIMARY KEY NOT NULL,
	"conversation_id" uuid,
	"model" text,
	"tokens_in" integer,
	"tokens_out" integer,
	"cost_micros" bigint,
	"status" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"module" text NOT NULL,
	"event_id" uuid,
	"title" text,
	"state" jsonb,
	"librechat_conversation_id" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid,
	"seq" integer,
	"role" text,
	"content" text,
	"attachments" uuid[],
	"tool_summary" jsonb,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "tool_calls" (
	"run_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"tool" text,
	"facts_read" text[],
	"facts_written" text[],
	"materials_read" uuid[],
	"ok" boolean,
	"created_at" timestamp with time zone,
	CONSTRAINT "tool_calls_run_id_seq_pk" PRIMARY KEY("run_id","seq")
);
--> statement-breakpoint
CREATE TABLE "outbox" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"topic" text NOT NULL,
	"key" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delivered_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identities" ADD CONSTRAINT "identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fact_revisions" ADD CONSTRAINT "fact_revisions_fact_id_facts_id_fk" FOREIGN KEY ("fact_id") REFERENCES "public"."facts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facts" ADD CONSTRAINT "facts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "layouts" ADD CONSTRAINT "layouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_heads" ADD CONSTRAINT "profile_heads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publications" ADD CONSTRAINT "publications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_chunks" ADD CONSTRAINT "material_chunks_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_redactions" ADD CONSTRAINT "material_redactions_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "materials" ADD CONSTRAINT "materials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_channels" ADD CONSTRAINT "contact_channels_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "facts_owner" ON "facts" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "facts_event" ON "facts" USING btree ("event_id") WHERE "facts"."event_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "one_active_grant" ON "contact_grants" USING btree (LEAST("requester_id", "target_id"),GREATEST("requester_id", "target_id")) WHERE "contact_grants"."status" IN ('pending','accepted');--> statement-breakpoint
CREATE INDEX "outbox_undelivered" ON "outbox" USING btree ("id") WHERE "outbox"."delivered_at" IS NULL;