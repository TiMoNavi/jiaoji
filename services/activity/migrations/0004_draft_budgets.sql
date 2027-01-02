CREATE TABLE "activity"."draft_budgets" (
	"event_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"reserved_fen" integer NOT NULL,
	CONSTRAINT "draft_budgets_event_id_kind_pk" PRIMARY KEY("event_id","kind"),
	CONSTRAINT "nonnegative_draft_budget" CHECK ("activity"."draft_budgets"."reserved_fen" >= 0)
);
