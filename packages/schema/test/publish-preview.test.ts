import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  defaultTemplateId,
  EMPTY_EVENT_INFO,
  eventTemplate,
  initialBoards,
  initialProgram,
  PublishPreview,
  RegistrationFormChange,
  RosterOverview,
} from "../src";

const initial_setup = { expected_user_id: randomUUID(), request_id: randomUUID() };
const registration = { form_version: 0, roster_receipt: null };
const preview = {
  ...initial_setup,
  template_id: defaultTemplateId,
  join_policy: "open",
  info: EMPTY_EVENT_INFO,
  registration,
};

it("建场只核对已有资料、问卷版本和名单回执，不接收名单或凭据", () => {
  expect(PublishPreview.parse(preview)).toEqual(preview);
  const bad = [
    { ...preview, rows: [] },
    { ...preview, registration: { ...registration, phone: "x" } },
  ];
  for (const input of bad) expect(PublishPreview.safeParse(input).success).toBe(false);
  expect(
    RegistrationFormChange.parse({ version: 0, enabled: false, questions: [] }),
  ).not.toHaveProperty("initial_setup");
});

it("只限名单必须带回执，其他方式不能带，只有审核场可以附问卷", () => {
  const roster = { ...registration, roster_receipt: randomUUID() };
  const approval = { ...registration, form_version: 1 };
  for (const [join_policy, checked] of [
    ["roster", roster],
    ["approval", approval],
  ]) {
    expect(
      PublishPreview.safeParse({ ...preview, join_policy, registration: checked }).success,
    ).toBe(true);
    expect(PublishPreview.safeParse({ ...preview, registration: checked }).success).toBe(false);
  }
  expect(PublishPreview.safeParse({ ...preview, join_policy: "roster" }).success).toBe(false);
});

it("只有明确选了参赛方式时才采用新版步骤，生成的板块设置互相独立", () => {
  const old = eventTemplate(defaultTemplateId);
  const competitionPlan = { phases: [old.phases[0]!], matchGoals: ["认识参赛人"] };
  const template = { ...old, competitionPlan };
  expect(initialProgram(template).matchGoals).toEqual(old.matchGoals);
  expect(initialProgram(template, "individual")).toEqual(competitionPlan);
  const fixture = {
    initial: [{ kind: "board" as const, by_entry: { either: { config: { allow_solo: true } } } }],
  };
  const board = initialBoards(fixture, "either")[0]!;
  board.config!.allow_solo = false;
  expect(initialBoards(fixture, "either")[0]!.config!.allow_solo).toBe(true);
});

it("没有首写回执的旧名单仍可读，回执必须是后台给出的编号", () => {
  const old = { admits: true, methods: ["phone"], total: 0, claimed: 0, awaiting: 0, entries: [] };
  expect(RosterOverview.parse(old)).toEqual(old);
  const current = { ...old, roster_receipt: randomUUID() };
  expect(RosterOverview.parse(current)).toEqual(current);
  for (const roster_receipt of [null, "", "1234"]) {
    expect(RosterOverview.safeParse({ ...old, roster_receipt }).success).toBe(false);
  }
});
