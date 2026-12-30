import type { Display, DeskState } from "../../module-view";
import type { Tasks } from "../../activity-types";

function readDesk({ config, data }: Tasks): DeskState {
  const progress = data.progress ?? [];
  return {
    hasRecords: progress.length > 0,
    recordLabel: "打卡",
    confirmLabel: "确认打卡",
    pendingLabel: "未完成",
    options: config.tasks,
    codes: data.codes,
    records(task) {
      const records = new Map<string, string>();
      for (const row of progress) if (row.done.includes(task)) records.set(row.user_id, "已完成");
      return records;
    },
    mark: (user_id, done, task_id) => ({ user_id, task_id, done }),
  };
}

export default {
  desk: { includeSelf: false, read: readDesk },
  brief: (item) => item.config.tasks.length + " 项任务",
} satisfies Display<Tasks>;
