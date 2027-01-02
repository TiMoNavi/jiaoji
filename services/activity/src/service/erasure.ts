import type { Db } from "@jiaoji/db";
import { activities, activityActions, contentReports, draftBudgets } from "../db";
import { asc, eq, sql } from "drizzle-orm";
import { recordActivityChange } from "./updates";
import { moduleOf } from "./states";
import { eraseFeedback, removeEventFeedback } from "../feedback";

/** 账号注销：删掉这个人在各模块里的数据和操作记录 */
export async function eraseActivityData(
  db: Pick<Db, "select" | "delete" | "update" | "insert">,
  userId: string,
) {
  await eraseFeedback(db, userId);
  await db.delete(contentReports).where(eq(contentReports.reporterId, userId));
  await db
    .update(contentReports)
    .set({ resolvedBy: null, decisionId: null })
    .where(eq(contentReports.resolvedBy, userId));
  // 与写入保持一致，先按板块编号加锁，再清理操作回执。
  const rows = await db
    .select()
    .from(activities)
    .where(
      sql`strpos(${activities.state}::text, ${userId}) > 0 or strpos(${activities.config}::text, ${userId}) > 0`,
    )
    .orderBy(asc(activities.id))
    .for("update");
  await db
    .delete(activityActions)
    .where(
      sql`${activityActions.actorId} = ${userId} or ${activityActions.input}->>'user_id' = ${userId}`,
    );
  for (const row of rows) {
    const module = moduleOf(row.kind);
    await db
      .update(activities)
      .set({
        state: module.forget(row.state, userId),
        config: module.forgetConfig?.(row.config, userId) ?? row.config,
      })
      .where(eq(activities.id, row.id));
    await recordActivityChange(db, row);
  }
}

/** 活动删掉了（只有草稿能删）：它的板块一起清掉 */
export async function removeEventActivities(db: Pick<Db, "delete">, eventId: string) {
  await removeEventFeedback(db, eventId);
  await db.delete(draftBudgets).where(eq(draftBudgets.eventId, eventId));
  await db.delete(contentReports).where(eq(contentReports.eventId, eventId));
  // 动作记录随板块级联删除
  await db.delete(activities).where(eq(activities.eventId, eventId));
}
