import { randomUUID } from "node:crypto";
import type { ActivityKind, EventTemplateId, ScheduleItem } from "@jiaoji/schema";

interface Sample {
  event: string;
  template: EventTemplateId;
  kinds: ActivityKind[];
  links: Partial<Record<ActivityKind, Record<string, ActivityKind>>>;
  missing: string[];
}

// 按发布活动批复独立列出起始板块和接入关系。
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
    kinds: ["checkin"],
    links: {},
    missing: [],
  },
  {
    event: "城市声音分享会",
    template: "sharing_session",
    kinds: ["checkin"],
    links: {},
    missing: [],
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
