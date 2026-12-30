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
  creationGroups,
  initialBoards,
  initialProgram,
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

it("六张卡按样稿排序，先选学术或行业都沿用同一张会议论坛卡", () => {
  const ids = [
    "custom",
    "academy",
    "forum",
    "academic",
    "sharing_session",
    "hackathon",
    "casual",
  ] as const;
  const groups = creationGroups(ids.map(eventTemplate));
  expect(
    groups.map(({ card, templates }) => [
      card.label,
      card.hint,
      card.example,
      templates.map((t) => t.id),
      templates[0]!.setup.join,
    ]),
  ).toEqual([
    ["休闲局", "桌游、徒步、聚餐", "周六河边桌游局", ["casual"], "open"],
    ["比赛", "黑客松、球赛", "智能硬件挑战赛", ["hackathon"], "approval"],
    ["分享讲座", "讲座、读书会", "城市声音分享会", ["sharing_session"], "open"],
    ["会议论坛", "行业会、学术会", "低碳出行论坛", ["academic", "forum"], "approval"],
    ["课程培训", "工作坊、班级活动", "陶艺入门工作坊", ["academy"], "roster"],
    ["其他活动", "上面都不像", "周六见一面", ["custom"], "open"],
  ]);
  expect(groups.filter(({ card }) => card.competition).map(({ card }) => card.label)).toEqual([
    "比赛",
  ]);
  expect(groups[3]!.templates.map((t) => t.creation?.variant)).toEqual(["学术", "行业"]);
});

it("会议论坛共用谁能来，但访谈镜头、额外字段、找人目标和需要的可见范围各自保留", () => {
  expect(eventTemplate("academic")).toMatchObject({
    lens: "academic",
    facets: ["research", "publications"],
    matchGoals: ["同方向交流", "方法互补", "找合作者"],
    setup: { join: "approval", needs_visibility: "members" },
    sessionsRequired: true,
  });
  expect(eventTemplate("forum")).toMatchObject({
    lens: "pro",
    facets: ["company", "resources"],
    matchGoals: ["业务合作", "招聘", "投资"],
    setup: { join: "approval", needs_visibility: "private" },
    omitCommercialIntent: true,
  });
});

it("同一比赛模板可个人、组队或两者都行，未选择时保留旧连接", () => {
  const competition = eventTemplate("hackathon");
  const individual = initialBoards(competition, "individual");
  expect(individual.map((item) => item.kind)).toEqual(["schedule", "checkin", "board", "contest"]);
  expect(individual.find((item) => item.kind === "board")?.links).toEqual({});
  const mixed = initialBoards(competition, "either");
  expect(mixed.find((item) => item.kind === "board")).toEqual({
    kind: "board",
    links: { teams: "team" },
    config: { allow_solo: true },
  });
  const original = initialBoards(competition);
  expect(original).toEqual(initialBoards(competition, "team"));
  expect(original.find((item) => item.kind === "board")).toStrictEqual({
    kind: "board",
    links: { teams: "team" },
    config: undefined,
  });
  for (const boards of [individual, mixed, original])
    expect(boards.find((item) => item.kind === "contest")?.links).toEqual({ entries: "board" });
});

it("讲座经广场收集问题，普通听众可以发帖", () => {
  const lecture = eventTemplate("sharing_session");
  const live = lecture.phases.filter((phase) => phase.period === "live");
  expect(live.map((phase) => phase.label)).toEqual(["签到", "分享", "提问"]);
  expect(live.at(-1)?.guide.button.target).toBe("plaza");
  expect(lecture.setup.posting).toBe("members");
});

it("只有明确参赛且声明比赛步骤时才使用新方案，旧模板不重排", () => {
  for (const template of startingTemplates) {
    const original = { phases: template.phases, matchGoals: template.matchGoals };
    expect(initialProgram(template)).toEqual(original);
    for (const choice of ["individual", "team", "either"] as const) {
      const program = initialProgram(template, choice);
      expect(program).toEqual(template.competitionPlan ?? original);
      if (!template.competitionPlan) continue;
      const inputs = {
        revision: 0,
        time_zone: "Asia/Shanghai",
        template_id: template.id,
        phases: program.phases,
      };
      expect(SavePhaseSchedule.parse(inputs)).toEqual(inputs);
    }
  }
});

it("比赛方案跟着说明走，换模板编号仍能使用同一套步骤", () => {
  const competition = eventTemplate("hackathon");
  const another = { ...eventTemplate("custom"), competitionPlan: competition.competitionPlan };
  expect(initialProgram(another, "individual").phases.map((p) => p.label)).toEqual([
    "报名",
    "签到",
    "比赛进行",
    "评选",
    "颁奖",
    "回顾",
  ]);
  expect(initialProgram(another).phases).toEqual(eventTemplate("custom").phases);
});
