CREATE TABLE "agent"."runtime_agents" (
	"ref" text PRIMARY KEY NOT NULL,
	"agent_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
