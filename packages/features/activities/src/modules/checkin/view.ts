import { blockDefinition } from "@jiaoji/schema";
import { stamp } from "../../manage/clock";
import { checkinSource } from "./receipt";
import type { Display, DeskState } from "../../module-view";
import type { Checkin } from "../../activity-types";
export function signedCount(item: Checkin) {
  return item.data.present?.filter((entry) => !entry.historical).length ?? 0;
}

function readDesk({ data }: Checkin): DeskState {
  const entries = data.present ?? [];
  return {
    hasRecords: entries.length > 0,
    recordLabel: "签到",
    confirmLabel: "补签",
    pendingLabel: "未签到",
    sessionLabel: data.session_label,
    references: new Map(entries.map((entry) => [entry.user_id, entry.checkin_ref])),
    records(_task, zone, locked) {
      const records = new Map<string, string>();
      for (const entry of entries) {
        if (entry.historical && !locked) continue;
        records.set(
          entry.user_id,
          entry.historical
            ? "历史签到，入场待核实"
            : stamp(entry.at, zone) + " · " + checkinSource(entry.source, entry.by),
        );
      }
      return records;
    },
    mark: (user_id, present, _task, checkin_ref) => ({ user_id, present, checkin_ref }),
  };
}

export default {
  desk: { includeSelf: true, read: readDesk },
  brief(item) {
    const count = signedCount(item) + " / " + (item.data.expected ?? 0) + " 人";
    return [item.data.session_label, count].filter(Boolean).join(" · ");
  },
  option(item) {
    const label = item.data.session_label;
    if (!label) return item.title;
    if (item.title === blockDefinition(item.kind).title) return label;
    return item.links.sessions ? label + " · " + item.title : item.title + " · " + label;
  },
} satisfies Display<Checkin>;
