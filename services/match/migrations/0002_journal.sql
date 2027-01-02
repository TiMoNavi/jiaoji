CREATE TABLE "match"."model_calls" (
	"call_id" uuid PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"prompt" integer,
	"completion" integer,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "model_calls_tokens" CHECK ("match"."model_calls"."prompt" >= 0 and "match"."model_calls"."completion" >= 0)
);
--> statement-breakpoint
CREATE TABLE "match"."match_picks" (
	"recommendation_id" uuid PRIMARY KEY NOT NULL,
	"display_order" bigserial NOT NULL,
	"event_id" uuid NOT NULL,
	"viewer_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"viewer_admission_id" uuid NOT NULL,
	"target_admission_id" uuid NOT NULL,
	"surface" text NOT NULL,
	"session_id" uuid,
	"phase_id" text,
	"phase_version" integer NOT NULL,
	"direction_key" text NOT NULL,
	"team_board_id" uuid,
	"team_id" uuid,
	"snapshot" jsonb NOT NULL,
	"reaction" text,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "match_picks_distinct" CHECK ("match"."match_picks"."viewer_id"<>"match"."match_picks"."target_id"),
	CONSTRAINT "match_picks_surface" CHECK ("match"."match_picks"."surface" in ('discover','dialogue','team')),
	CONSTRAINT "match_picks_session_scope" CHECK (("match"."match_picks"."surface"='dialogue')=("match"."match_picks"."session_id" is not null)),
	CONSTRAINT "match_picks_team_scope" CHECK (("match"."match_picks"."surface"='team')=("match"."match_picks"."team_board_id" is not null) AND
      ("match"."match_picks"."surface"='team')=("match"."match_picks"."team_id" is not null)),
	CONSTRAINT "match_picks_phase_version" CHECK ("match"."match_picks"."phase_version" >= 0),
	CONSTRAINT "match_picks_direction" CHECK ("match"."match_picks"."direction_key" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "match_picks_reaction" CHECK ("match"."match_picks"."reaction" in ('skip','known','interested'))
);
--> statement-breakpoint
CREATE INDEX "model_calls_user" ON "match"."model_calls" USING btree ("user_id","event_id");--> statement-breakpoint
CREATE INDEX "model_calls_event" ON "match"."model_calls" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "match_picks_session" ON "match"."match_picks" USING btree ("event_id","viewer_id","session_id","display_order");--> statement-breakpoint
CREATE INDEX "match_picks_viewer" ON "match"."match_picks" USING btree ("viewer_id","event_id","reaction","direction_key");--> statement-breakpoint
CREATE INDEX "match_picks_target" ON "match"."match_picks" USING btree ("target_id");