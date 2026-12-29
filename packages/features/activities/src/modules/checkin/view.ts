import type { Display } from "../../module-view";
import type { Checkin } from "../../activity-types";
export function signedCount(item: Checkin) {
  return item.data.present?.filter((entry) => !entry.historical).length ?? 0;
}

export default {
  brief(item) {
    const count = signedCount(item) + " / " + (item.data.expected ?? 0) + " 人";
    return [item.data.session_label, count].filter(Boolean).join(" · ");
  },
  option(item) {
    const label = item.data.session_label;
    if (!label) return item.title;
    if (item.title === "签到") return label;
    return item.links.sessions ? label + " · " + item.title : item.title + " · " + label;
  },
} satisfies Display<Checkin>;
