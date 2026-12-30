import type { ActivityHomeModule } from "@jiaoji/schema";
import type { HomeData } from "../../sources";
import type { HomeEntry } from "../../entry";

function detail(item: Extract<ActivityHomeModule, { kind: "checkin" }>, data: HomeData) {
  if (item.checked_in && item.item_id) {
    const signed = new Set(
      data.activity?.modules.flatMap((row) =>
        row.kind === "checkin" &&
        row.status !== "closed" &&
        row.checked_in &&
        row.item_id &&
        row.schedule_id === item.schedule_id
          ? [row.item_id]
          : [],
      ),
    );
    return `已签 ${signed.size} 场`;
  }
  if (item.checked_in) return "已签到";
  if (item.actions.includes("scan")) return item.item_id ? "分场签到" : "去扫码";
  return "查记录";
}

export default {
  describe(item, { session, data }) {
    if (item.kind !== "checkin") return null;
    const here =
      session && item.schedule_id === session.activity_id && item.item_id === session.target_id;
    // 非本厅和失效的关联不进入本场入口列表，只有明确的全场签到可用。
    if (!here && (item.item_id !== null || item.schedule_id)) return null;
    return {
      priority: here ? 1 : 0,
      detail: detail(item, data),
      done: item.checked_in,
      button: item.checked_in || !item.actions.includes("scan") ? "查签到记录" : undefined,
    };
  },
} satisfies HomeEntry;
