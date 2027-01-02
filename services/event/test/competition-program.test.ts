import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { CompetitionEntry, OwnedEvent, PhaseSchedule, eventTemplate } from "@jiaoji/schema";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { admin, owner, peer, phaseServer } from "./fixtures/phase-app";
import { riverStudio, slots, times } from "./fixtures/phase-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let now: string;
let server: ReturnType<typeof phaseServer>;
const status = async () => ({ created: true, activities: [], issues: [] });
const template_id = "hackathon";
const template = eventTemplate(template_id);
const labels = ["报名", "签到", "比赛进行", "评选", "颁奖", "回顾"];

beforeAll(async () => {
  memory = await createTestDb();
  server = phaseServer(memory.db as unknown as Db, () => new Date(now), {
    activities: { applyPreset: status, presetStatus: status, copyConfiguration: status },
  });
}, 60_000);
beforeEach(() => {
  now = times.before;
});
afterAll(async () => memory?.pg.close());

async function draft(competition_entry?: CompetitionEntry, pending = false) {
  const title = competition_entry === "individual" ? "湖畔摄影比赛" : "社区篮球赛";
  const body = {
    ...riverStudio,
    title,
    description: "",
    competition_entry,
    template_id,
    request_id: randomUUID(),
    ...(pending ? { starts_at: null, ends_at: null, time_pending: true } : {}),
  };
  const response = await server.call(owner, "POST", "", body);
  expect(response.status).toBe(201);
  return OwnedEvent.parse(await response.json()).id;
}

async function memberPlan(id: string) {
  const response = await server.call(peer, "GET", id + "/phases");
  expect(response.status).toBe(200);
  return PhaseSchedule.parse(await response.json());
}

it.each(CompetitionEntry.options)("%s 场使用比赛安排，不要求组队、开发或路演", async (entry) => {
  const id = await draft(entry);
  const { service } = server;
  const plan = await service.phases(owner, id);
  expect(plan.phases.map((phase) => phase.label)).toEqual(labels);
  expect(plan.phases.filter((phase) => phase.period === "live").map((p) => p.label)).toEqual(
    labels.slice(1, -1),
  );
  await service.publish(owner, id);
  const context = await service.context(id);
  expect(context?.profile.match_goals).toEqual(template.competitionPlan?.matchGoals);
  expect(context?.profile.phases).toEqual(plan.phases);
  expect(JSON.stringify([plan.phases, context?.profile.match_goals])).not.toMatch(
    /组队|队友|原型|路演|开发|技术求助|"team"|recruiting/u,
  );
  for (const phase of plan.phases) {
    now = phase.starts_at ?? times.before;
    const current = await memberPlan(id);
    expect(current.current_phase).toBe(phase.id);
    expect(current.phases.map((item) => item.label)).toEqual(labels);
  }
  expect((await memberPlan(id)).ended).toBe(true);
});

it("时间待定先保留报名，首次定时后从签到开始，手动选择不被资料修改覆盖", async () => {
  const id = await draft("team", true);
  const { service } = server;
  await service.publish(owner, id);
  const pending = await service.phases(owner, id);
  expect(pending.current_phase).toBe(pending.phases[0]!.id);
  expect(pending.phases.every((phase) => !phase.starts_at && !phase.until)).toBe(true);
  await service.update(owner, id, {
    time_pending: false,
    starts_at: riverStudio.starts_at,
    ends_at: riverStudio.ends_at,
  });
  now = times.opens;
  const timed = await service.phases(owner, id);
  expect(timed.phases.map((phase) => phase.label)).toEqual(labels);
  expect(timed.current_phase).toBe(timed.phases[1]!.id);
  const phase_id = timed.phases[2]!.id;
  await service.editPhases(admin, id, { revision: timed.revision, phase_id });
  await service.update(owner, id, { capacity: 30 });
  expect(await service.phases(owner, id)).toMatchObject({
    current_phase: phase_id,
    manual_phase: phase_id,
    phases: timed.phases,
  });
});

it("同一模板没选参赛方式，继续用旧的五步和找人目标", async () => {
  const id = await draft();
  await server.service.publish(owner, id);
  const context = await server.service.context(id);
  expect(context?.profile.phases.map((phase) => phase.id)).toEqual(slots.hackathon);
  expect(context?.profile.match_goals).toEqual(["角色互补", "技术求助"]);
});

it("默认主线也藏起未配置板块，普通引导保留，管理和主页组装取完整稿", async () => {
  const id = await draft("individual");
  await server.service.publish(owner, id);
  const plan = await server.service.phases(admin, id);
  const member = await memberPlan(id);
  expect(member.phases[0]?.guide?.button.target).toBe("info");
  expect(member.phases.slice(1).every((phase) => !phase.guide)).toBe(true);
  expect(JSON.stringify(member)).not.toMatch(/"schedule"|"board"|"contest"|查看评选规则/u);
  expect(plan.phases[3]?.guide?.button.target).toBe("contest");
  expect((await server.service.memberHome(peer, id))?.phases).toEqual(plan.phases);
  await server.service.update(owner, id, { settings: { entrances: { people: false } } });
  const hidden = await memberPlan(id);
  expect(hidden.phases.every((phase) => !phase.guide && !phase.goal)).toBe(true);
  expect((await server.service.phases(owner, id)).phases).toEqual(plan.phases);
});

it("只在主按钮、小步、突出入口或找人方向引用板块，成员时段也不返回引导", async () => {
  const id = await draft("either");
  const plan = await server.service.phases(owner, id);
  const activity_id = randomUUID();
  const prompt = { target: "schedule", label: "分场安排草稿" };
  const changes = [
    { button: prompt },
    { steps: [prompt] },
    { focus: ["schedule"] },
    { focus_ids: [activity_id] },
    { via: "team" },
    { button: { ...prompt, target: "info", activity_id } },
  ];
  const neutral = plan.phases[0]!.guide!;
  const phases = plan.phases.map((phase, index) => ({
    ...phase,
    guide: { ...neutral, headline: "主办方排期草稿", ...changes[index] },
  }));
  const update = { phases, template_id, time_zone: plan.time_zone, revision: plan.revision };
  expect((await server.call(owner, "PUT", id + "/phases", update)).status).toBe(200);
  await server.service.publish(owner, id);
  const member = await memberPlan(id);
  expect(member.phases.every((phase) => !phase.guide)).toBe(true);
  expect(JSON.stringify(member)).not.toContain(activity_id);
  expect(JSON.stringify(member)).not.toContain("草稿");
  expect((await server.service.phases(admin, id)).phases).toEqual(phases);
  expect((await server.service.memberHome(peer, id))?.phases).toEqual(phases);
});
