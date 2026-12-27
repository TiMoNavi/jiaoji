import type { ExportReminderKind } from "@jiaoji/schema";
import type { EventRow } from "../service/types";

const day = 24 * 60 * 60 * 1000;
export const retentionTime = 30 * day;

interface Window {
  kind: ExportReminderKind;
  stage: number;
  after: number;
  through: number;
}

/** 将提醒时间换算成活动结束时刻的范围。左边界不含，右边界含，以真实经过的小时数为准。 */
export function windowsAt(now: Date): Window[] {
  const time = now.getTime();
  const cleanup = time - retentionTime;
  return [
    { kind: "export_ending", stage: 1, after: time, through: time + day },
    { kind: "export_week", stage: 2, after: cleanup + day, through: cleanup + 7 * day },
    { kind: "export_day", stage: 3, after: cleanup, through: cleanup + day },
  ];
}

export function reminderAt(end: string | null, now: Date) {
  if (!end) return;
  const instant = Date.parse(end);
  return windowsAt(now).find((window) => window.after < instant && instant <= window.through);
}

/** 改回原值也不得让旧目标复活。只换时区表示、不换时刻时保留发送状态。 */
export function resetReminders(current: EventRow, next: string | null) {
  const previous = current.info.ends_at;
  if (previous === next || (previous && next && Date.parse(previous) === Date.parse(next)))
    return {};
  return { retentionRevision: current.retentionRevision + 1, reminderStage: 0 };
}
