import { randomUUID } from "node:crypto";
import type { ActivityKind, EventTemplateId } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { moduleOf, parse } from "../service/states";
import { wire } from "../service/store";
import type { Row } from "../service/types";

interface Step {
  kind: ActivityKind;
  links?: Record<string, ActivityKind>;
}

const meeting: Step[] = [{ kind: "schedule" }, { kind: "checkin" }];

const presets: Record<EventTemplateId, Step[]> = {
  hackathon: [
    ...meeting,
    { kind: "team" },
    { kind: "board", links: { teams: "team" } },
    { kind: "contest", links: { entries: "board" } },
  ],
  academy: meeting,
  academic: [{ kind: "schedule" }, { kind: "checkin", links: { sessions: "schedule" } }],
  forum: meeting,
  casual: [
    { kind: "checkin" },
    { kind: "tasks" },
    { kind: "lottery", links: { attendees: "checkin", completions: "tasks" } },
  ],
  custom: [],
};

function connect(step: Step, earlier: Row[]) {
  const links: Record<string, string> = {};
  for (const [slot, kind] of Object.entries(step.links ?? {})) {
    const source = earlier.find((row) => row.kind === kind);
    if (!source) throw new AppError("validation_failed", "模板缺少关联板块，请重新选择模板");
    links[slot] = source.id;
  }
  return links;
}

export function presetRows(eventId: string, template: EventTemplateId): Row[] {
  const steps = presets[template];
  // 同一批的创建时间相同，列表第二排序键为编号，保留模板里的展示顺序。
  const ids = steps.map(() => randomUUID()).sort();
  const now = new Date();
  const rows: Row[] = [];
  for (const [index, step] of steps.entries()) {
    const module = moduleOf(step.kind);
    const links = connect(step, rows);
    const config = parse(module.config, module.defaultConfig());
    wire(module, config, links, rows);
    rows.push({
      id: ids[index]!,
      eventId,
      kind: module.kind,
      kindVersion: module.version,
      title: module.title,
      config,
      links,
      state: module.initialState(),
      open: true,
      version: 0,
      createdAt: now,
      updatedAt: now,
    });
  }
  return rows;
}
