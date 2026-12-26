import { randomUUID } from "node:crypto";
import type { ActivityKind, EventTemplateId, ScheduleItem } from "@jiaoji/schema";

interface Sample {
  event: string;
  template: EventTemplateId;
  kinds: ActivityKind[];
  links: Partial<Record<ActivityKind, Record<string, ActivityKind>>>;
  missing: string[];
}

// 预期来自 mechanisms.md 的六行，与生产代码的模板定义分开。
export const samples: Sample[] = [
  {
    event: "灯塔造物赛",
    template: "hackathon",
    kinds: ["schedule", "checkin", "team", "board", "contest"],
    links: { board: { teams: "team" }, contest: { entries: "board" } },
    missing: ["schedule.items", "contest.judges"],
  },
  {
    event: "风筝学院体验日",
    template: "academy",
    kinds: ["schedule", "checkin"],
    links: {},
    missing: ["schedule.items"],
  },
  {
    event: "山海观测研讨会",
    template: "academic",
    kinds: ["schedule", "checkin"],
    links: { checkin: { sessions: "schedule" } },
    missing: ["schedule.items", "checkin.item_id"],
  },
  {
    event: "萤火圆桌",
    template: "forum",
    kinds: ["schedule", "checkin"],
    links: {},
    missing: ["schedule.items"],
  },
  {
    event: "纸桥游园会",
    template: "casual",
    kinds: ["checkin", "tasks", "lottery"],
    links: { lottery: { attendees: "checkin", completions: "tasks" } },
    missing: ["tasks.tasks", "lottery.prizes"],
  },
  {
    event: "街角散步",
    template: "custom",
    kinds: [],
    links: {},
    missing: [],
  },
];

export function session(title: string): ScheduleItem {
  return {
    id: randomUUID(),
    title,
    starts_at: "2030-06-02T03:00:00Z",
    ends_at: null,
    track: "",
    location: "",
    description: "",
    speaker: "",
  };
}
