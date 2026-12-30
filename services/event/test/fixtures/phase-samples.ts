import type { EventEdit } from "@jiaoji/schema";

export const riverStudio: EventEdit = {
  title: "河岸共创日",
  description: "在河边做一个能当场演示的原型。",
  kind: "hackathon",
  location: "白帆工坊",
  starts_at: "2027-04-12T09:00:00+08:00",
  ends_at: "2027-04-12T18:00:00+08:00",
  audience: "对社区设计感兴趣的伙伴",
};

export const slots = {
  hackathon: ["signup", "team", "build", "demo", "after"],
  sharing_session: ["pre", "checkin", "share", "questions", "after"],
  academy: ["pre", "checkin", "during", "wrap", "after"],
  academic: ["pre", "checkin", "session", "break", "after"],
  forum: ["pre", "talk", "panel", "expo", "after"],
  casual: ["checkin", "icebreak", "group", "free", "after"],
  custom: ["pre", "checkin", "during", "wrap", "after"],
} as const;

export const legacyDinner = [
  { id: "pre", label: "会前", goal: "了解彼此" },
  { id: "session", label: "分会场", goal: "交流报告" },
  { id: "break", label: "茶歇", goal: "认识同行" },
  { id: "dinner", label: "晚宴", goal: "深入交流", starts_at: "2027-04-12T17:00:00+08:00" },
];

export const times = {
  before: "2027-04-12T00:59:59.999Z",
  opens: "2027-04-12T01:00:00Z",
  second: "2027-04-12T04:00:00Z",
  third: "2027-04-12T07:00:00Z",
  end: "2027-04-12T10:00:00Z",
};
