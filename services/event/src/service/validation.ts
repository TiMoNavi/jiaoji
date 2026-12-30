import type { EventInfo } from "@jiaoji/schema";
import { missingForPublish, pendingTimeConflict } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";

export function checkTimes(info: EventInfo) {
  if (pendingTimeConflict(info))
    throw new AppError("validation_failed", "时间待定不能同时填写起止时间或选择手动推进");
  if (info.untimed && (info.starts_at || info.ends_at))
    throw new AppError("validation_failed", "选择手动推进时，请清空活动开始和结束时间");
  if (info.starts_at && info.ends_at && Date.parse(info.ends_at) <= Date.parse(info.starts_at)) {
    throw new AppError("validation_failed", "结束时间要晚于开始时间");
  }
}

export function checkComplete(info: EventInfo) {
  const missing = missingForPublish(info);
  if (missing.length > 0) {
    throw new AppError("validation_failed", `还差：${missing.join("、")}`, { missing });
  }
}

/** null 表示清掉，undefined 表示不改 */
export function toDate(value: string | null | undefined) {
  return value ? new Date(value) : value === null ? null : undefined;
}
