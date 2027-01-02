import { randomUUID } from "node:crypto";
import {
  BUILTIN_LENSES,
  EventContext,
  type ActivityCard,
  type EventTemplateId,
} from "@jiaoji/schema";

export function event(template: EventTemplateId, current_phase?: string): EventContext {
  const kind = template === "academy" ? "custom" : template;
  return EventContext.parse({
    id: randomUUID(),
    title: "纸桥展",
    description: "校园临时展",
    current_phase,
    profile: {
      template_id: template,
      kind,
      audience: "手作爱好者",
      size: 300,
      phases: [{ id: current_phase ?? "pre", label: "自定义显示名", goal: "交流" }],
      lens: BUILTIN_LENSES.pro,
      match_goals: ["共同创作"],
      version: 1,
    },
  });
}

type Fields = Pick<ActivityCard, "activity_id" | "target_id" | "source_version" | "title">;

const samples: Record<ActivityCard["kind"], (base: Fields) => ActivityCard> = {
  team: (base) => ({
    ...base,
    kind: "team",
    recruiting: "一起设计纸桥",
    gaps: ["折纸"],
    remaining: 2,
    actions: ["view", "apply"],
  }),
  project: (base) => ({
    ...base,
    kind: "project",
    summary: "纸桥模型",
    team_name: "小舟",
    gaps: ["讲解"],
    author_id: randomUUID(),
    actions: ["view"],
    placements: [{ contest_id: randomUUID(), track: "交流", rank: 2 }],
  }),
  session: (base) => ({
    ...base,
    kind: "session",
    track: "演示",
    speaker: "周舟",
    location: "展厅",
    starts_at: "2034-01-01T10:00:00Z",
    ends_at: null,
    favorite: false,
    when: "upcoming",
    actions: ["view", "favorite"],
  }),
  task: (base) => ({
    ...base,
    kind: "task",
    description: "到展位集章",
    verify: "code",
    actions: ["enter_code"],
  }),
};

export function cards(kind: ActivityCard["kind"], count: number) {
  const activity_id = randomUUID();
  return Array.from({ length: count }, (_, index) =>
    samples[kind]({
      activity_id,
      target_id: randomUUID(),
      source_version: "内部版本号",
      title: kind + index,
    }),
  );
}

export const selection = () => [
  ...cards("team", 10),
  ...cards("session", 10),
  ...cards("project", 10),
  ...cards("task", 10),
];
export const people = (n: number) =>
  Array.from({ length: n }, (_, rank) => ({ id: randomUUID(), rank }));
