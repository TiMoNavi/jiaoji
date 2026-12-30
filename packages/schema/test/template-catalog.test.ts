import { randomUUID } from "node:crypto";
import { widgetEntries, resolveEventSettings } from "../src/index";
import { missingForPublish, EMPTY_EVENT_INFO, defaultTemplateId } from "../src/index";
import { it, expect } from "vitest";
import {
  EventKind,
  EventTemplateId,
  startingTemplates,
  SavePhaseSchedule,
  eventTemplate,
  phaseAttributes,
} from "../src/index";

it.each(EventTemplateId.options)("%s 的全部初始步骤都能通过编辑、保存及找人约定", (template) => {
  const entry = eventTemplate(template);
  expect(EventKind.options).toContain(entry.kind);
  const phases = entry.phases.map((item) => {
    const { id, label, goal, period, layout, guide } = item;
    expect(phaseAttributes(template, { id })).toEqual({ period, layout });
    return { id, label, goal, period, layout, guide };
  });
  expect(
    SavePhaseSchedule.parse({
      revision: 0,
      time_zone: "Asia/Shanghai",
      template_id: template,
      phases,
    }).phases,
  ).toEqual(phases);
});

it("每种可建活动的类型都有同名模板，且初始模板互不重复", () => {
  expect(startingTemplates.map((t) => t.id)).toEqual(EventTemplateId.options);
  for (const kind of EventKind.options) expect(eventTemplate(kind).kind).toBe(kind);
});

it("不设时间需主办方明确选择，两端都空时才免填，旧场规则不变", () => {
  expect(eventTemplate(defaultTemplateId).default).toBe(true);
  const info = { ...EMPTY_EVENT_INFO, title: "写生", location: "湖畔", description: "画山水" };
  expect(missingForPublish(info)).toEqual(expect.arrayContaining(["开始时间", "结束时间"]));
  expect(missingForPublish({ ...info, untimed: true })).not.toContain("开始时间");
  expect(missingForPublish({ ...info, untimed: true })).not.toContain("结束时间");
  expect(
    missingForPublish({ ...info, untimed: true, starts_at: "2030-09-03T12:00:00Z" }),
  ).toContain("结束时间");
  expect(missingForPublish({ ...info, untimed: true, ends_at: "2030-09-03T12:00:00Z" })).toContain(
    "开始时间",
  );
});

it("同类小组件按实例设置，隐藏与依赖开关不借用其他实例", () => {
  const widgets = [
    { kind: "feedback" as const, id: randomUUID(), title: "第一天", open: true },
    { kind: "feedback" as const, id: randomUUID(), title: "第二天", open: false },
  ];
  const rows = widgetEntries(resolveEventSettings({ entrances: { widgets, hidden: ["plaza"] } }));
  expect(rows.filter((row) => row.kind === "feedback")).toMatchObject(widgets);
  expect(rows.find((row) => row.kind === "album")?.open).toBe(false);
  expect(rows.find((row) => row.kind === "icebreaker")?.open).toBe(true);
});

it("注明时段属性时，不会因编号恰好和旧安排相同取到另一种布局", () => {
  const template = startingTemplates.find((t) => t.phases.some((p) => p.period === "after"))!;
  const id = template.phases.find((p) => p.period === "after")!.id;
  expect(phaseAttributes(template.id, { id, period: "live" })).toEqual({
    period: "live",
    layout: "workshop",
  });
  expect(phaseAttributes(template.id, { id, layout: "welcome" })).toEqual({
    period: "live",
    layout: "welcome",
  });
  expect(phaseAttributes(template.id, { id }).period).toBe("after");
});
