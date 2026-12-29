import type { Display } from "../../module-view";
import type { Schedule } from "../../activity-types";

export default {
  brief: (item) => item.config.items.length + " 个环节",
  milestones: (activity) =>
    activity.config.items.flatMap((item) => [
      Date.parse(item.starts_at),
      item.ends_at ? Date.parse(item.ends_at) : Date.parse(item.starts_at) + 3_600_000,
    ]),
  notice: {
    address: "activity",
    unavailable: "原日程已变更或暂不可见，请返回活动主页查看最新安排。",
    matches: (item, notice) =>
      item.id === notice.target_id &&
      item.version >= notice.version &&
      item.config.items.some((session) => item.data.favorites.includes(session.id)),
  },
} satisfies Display<Schedule>;
