-- 旧评价和六项汇总都属于原入口。先回填再改组合主键，不重算已匿名的票数。
ALTER TABLE "activity"."activity_feedback" ADD COLUMN "instance_id" uuid DEFAULT '2aade5bf-57e9-4a8f-9cab-f04c4fb654d6' NOT NULL;--> statement-breakpoint
ALTER TABLE "activity"."feedback_totals" ADD COLUMN "instance_id" uuid DEFAULT '2aade5bf-57e9-4a8f-9cab-f04c4fb654d6' NOT NULL;--> statement-breakpoint
ALTER TABLE "activity"."activity_feedback" DROP CONSTRAINT "activity_feedback_event_id_user_id_pk";--> statement-breakpoint
ALTER TABLE "activity"."feedback_totals" DROP CONSTRAINT "feedback_totals_pkey";--> statement-breakpoint
ALTER TABLE "activity"."activity_feedback" ADD CONSTRAINT "activity_feedback_event_id_user_id_instance_id_pk" PRIMARY KEY("event_id","user_id","instance_id");--> statement-breakpoint
ALTER TABLE "activity"."feedback_totals" ADD CONSTRAINT "feedback_totals_event_id_instance_id_pk" PRIMARY KEY("event_id","instance_id");
