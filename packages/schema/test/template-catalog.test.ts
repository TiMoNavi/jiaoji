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
