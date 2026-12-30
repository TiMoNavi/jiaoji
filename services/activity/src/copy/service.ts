import type { Db } from "@jiaoji/db";
import { ActivityCopyInput, defaultTemplateId } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { activities } from "../db";
import { summarizePreset } from "../presets/status";
import { manager } from "../service/permissions";
import { listRows, lockEvent } from "../service/store";
import type { ActivitySignups } from "../service/types";
import { copyRows } from "./rows";

async function requireCreator(signups: ActivitySignups, eventId: string, userId: string) {
  const actor = await manager({ signups }, eventId, userId);
  // 管理员也有 organizer 权限，但报名服务仍标记其为参与成员。
  if (actor.participant !== false) throw new AppError("forbidden", "只有活动创建者能复制板块");
}

export async function copyConfiguration(
  db: Db,
  signups: ActivitySignups,
  input: ActivityCopyInput,
) {
  const parsed = ActivityCopyInput.safeParse(input);
  if (!parsed.success) throw new AppError("validation_failed", "请检查原活动和新活动编号");
  const sourceId = parsed.data.source_event_id.toLowerCase();
  const eventId = parsed.data.event_id.toLowerCase();
  const userId = parsed.data.user_id.toLowerCase();
  const template = parsed.data.template_id ?? defaultTemplateId;
  if (sourceId === eventId) throw new AppError("validation_failed", "复制到的活动不能是原活动");
  await requireCreator(signups, sourceId, userId);
  await requireCreator(signups, eventId, userId);

  return db.transaction(async (tx) => {
    // 两场按固定顺序加锁，防止交叉复制时相互等待。
    for (const id of [sourceId, eventId].sort()) await lockEvent(tx, id);
    const existing = await listRows(tx, eventId);
    if (existing.length) return summarizePreset(template, existing, false);

    const rows = await copyRows(tx, sourceId, eventId);
    const status = summarizePreset(template, rows, rows.length > 0);
    if (rows.length) await tx.insert(activities).values(rows);
    return status;
  });
}
