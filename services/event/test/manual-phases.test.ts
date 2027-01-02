import { randomUUID } from "node:crypto";
import { expect, it, beforeAll, afterAll } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { PhaseSchedule, type EventPhase } from "@jiaoji/schema";
import { owner, peer, admin, phaseServer } from "./fixtures/phase-app";
import { riverStudio, times } from "./fixtures/phase-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let server: ReturnType<typeof phaseServer>;
const now = () => new Date(times.second);
const details = { ...riverStudio, untimed: true, starts_at: null, ends_at: null };
const activity = {
  id: randomUUID(),
  title: "现场",
  kind: "checkin" as const,
  open: false,
  links: {},
};
const status = { created: true, activities: [activity], issues: [] };

beforeAll(async () => {
  memory = await createTestDb();
  server = phaseServer(memory.db as unknown as Db, now, {
    counts: async ({ event_ids }) => ({
      items: event_ids.map((event_id) => ({ event_id, active: 117, pending: 4 })),
    }),
    activities: {
      applyPreset: async () => status,
      presetStatus: async () => status,
      copyConfiguration: async () => status,
    },
  });
}, 60000);
afterAll(async () => memory?.pg.close());

function save(plan: PhaseSchedule, phases: EventPhase[], confirm_current?: string) {
  const { revision, time_zone, template_id } = plan;
  return server.call(owner, "PUT", plan.event_id + "/phases", {
    revision,
    time_zone,
    template_id,
    phases,
    confirm_current,
  });
}

const jump = (plan: PhaseSchedule, phase_id: string) =>
  server.service.editPhases(admin, plan.event_id, { revision: plan.revision, phase_id });

function memberPhases(plan: PhaseSchedule) {
  return plan.phases.map((phase) => {
    const visible = { ...phase };
    delete visible.guide;
    return visible;
  });
}

async function publish() {
  const draft = await server.service.create(owner, details);
  await server.service.publish(owner, draft.id);
  return server.service.phases(owner, draft.id);
}

it("主动选择不设时间，一步可发布，可在现场手动结束并保留实际结束时刻", async () => {
  const plan = await publish();
  const id = plan.event_id;
  expect(plan.phases).toHaveLength(1);
  const phase = plan.phases[0]!;
  expect(phase).toMatchObject({ period: "live" });
  expect(phase).not.toHaveProperty("starts_at");
  expect(phase).not.toHaveProperty("until");
  expect(plan).toMatchObject({
    current_phase: phase.id,
    next_at: null,
    ended: false,
    in_gap: false,
  });
  expect(await server.service.memberHome(peer, id)).toMatchObject({
    current_phase: phase.id,
    ended: false,
  });
  await server.service.endNow(owner, id);
  expect(await server.service.memberHome(peer, id)).toMatchObject({
    ended: true,
    info: { starts_at: null, ends_at: now().toISOString() },
  });
  await expect(jump(plan, phase.id)).rejects.toMatchObject({ code: "conflict" });
  await expect(server.service.update(owner, id, { ends_at: null })).rejects.toMatchObject({
    code: "conflict",
  });
  const updated = await server.service.update(owner, id, { capacity: 255 });
  expect(updated.info.ends_at).toBe(now().toISOString());
});

it("不以留空冒充手动模式，也不能搭配单边或成对起止时间", async () => {
  const draft = await server.service.create(owner, { ...details, untimed: false });
  await expect(server.service.publish(owner, draft.id)).rejects.toMatchObject({
    code: "validation_failed",
  });
  for (const starts_at of [null, times.opens]) {
    await expect(
      server.service.create(owner, { ...details, starts_at, ends_at: times.end }),
    ).rejects.toMatchObject({ code: "validation_failed" });
  }
  await server.service.update(owner, draft.id, { untimed: true });
  const plan = await server.service.phases(owner, draft.id);
  expect(plan.phases).toHaveLength(1);
  expect(
    (await save(plan, [{ ...plan.phases[0]!, starts_at: times.opens, until: times.end }])).status,
  ).toBe(422);
});

function steps(plan: PhaseSchedule, n: number) {
  const base = plan.phases[0]!;
  const button = { label: "活动介绍", target: "info" as const };
  return Array.from({ length: n }, (_, i) => ({
    ...base,
    id: i ? "meeting_" + i : base.id,
    label: "会面 " + i,
    goal: "找人一起制作风筝",
    guide: { ...base.guide!, button, steps: Array.from({ length: i % 6 }, () => button) },
  }));
}

it("在活动中更新当前步骤需明确确认，当前不能删，后续步骤可以增删重排", async () => {
  const plan = await publish();
  const phases = steps(plan, 12);
  const current = plan.current_phase!;
  const warning = await save(plan, phases);
  expect(warning.status).toBe(409);
  expect(await warning.json()).toMatchObject({
    error: {
      message: expect.stringContaining("117"),
      details: { current_phase: current, affected_count: 117 },
    },
  });
  expect((await save(plan, phases, "meeting_1")).status).toBe(409);
  expect((await save(plan, phases.slice(1), current)).status).toBe(409);
  const result = PhaseSchedule.parse(await (await save(plan, phases, current)).json());
  expect(result.phases).toEqual(phases);
  const next = [phases[0]!, phases[5]!, phases[1]!];
  const reordered = PhaseSchedule.parse(await (await save(result, next)).json());
  expect(reordered.phases).toEqual(next);
  const moved = await jump(reordered, next[1]!.id);
  const home = await server.service.memberHome(peer, plan.event_id);
  expect(home).toMatchObject({ current_phase: next[1]!.id, phases: next });
  expect(home?.phases[1]?.guide?.steps).toHaveLength(5);
  expect(home?.phases[0]?.guide?.steps).toHaveLength(0);
  const context = await server.service.context(plan.event_id);
  expect(context?.profile.phases[1]?.goal).toBe(next[1]!.goal);
  expect((await jump(moved, current)).current_phase).toBe(current);
});

it("零步、十三步、六个小步和重复编号都不能保存，失败不改原安排", async () => {
  const plan = await publish();
  const phases = steps(plan, 13);
  const current = plan.current_phase!;
  const guide = phases[5]!.guide;
  const extra = { ...phases[0]!, guide: { ...guide, steps: [...guide.steps, guide.button] } };
  for (const invalid of [[], phases, [extra], [phases[0]!, phases[0]!]]) {
    expect((await save(plan, invalid, current)).status).toBe(422);
  }
  expect(await server.service.phases(owner, plan.event_id)).toEqual(plan);
  expect(await server.service.phases(peer, plan.event_id)).toEqual({
    ...plan,
    phases: memberPhases(plan),
  });
});

it("调整入口时不接受与已关闭活动同号的小组件、同号组件和重复顺序", async () => {
  const { event_id: id } = await publish();
  const widget = { id: randomUUID(), kind: "plaza", title: "第二广场", open: false };
  const patch = (entrances: unknown) =>
    server.call(admin, "PATCH", id, { settings: { entrances } });
  for (const other of [activity, widget]) {
    expect(
      (await patch({ widgets: [widget, { ...widget, id: other.id.toUpperCase() }] })).status,
    ).toBe(422);
  }
  expect((await patch({ order: [widget.id, widget.id.toUpperCase()] })).status).toBe(422);
  expect((await patch({ widgets: [widget], order: [activity.id, widget.id] })).status).toBe(200);
  expect((await server.service.get(admin, id)).settings.entrances?.widgets).toEqual([widget]);
});

it("已发布的定时场改为手动，不丢失当前步骤与后续安排", async () => {
  const draft = await server.service.create(owner, riverStudio);
  await server.service.publish(owner, draft.id);
  const before = await server.service.phases(owner, draft.id);
  await server.service.update(owner, draft.id, { untimed: true, starts_at: null, ends_at: null });
  const after = await server.service.phases(peer, draft.id);
  expect(after.current_phase).toBe(before.current_phase);
  expect(after.phases.map((p) => p.id)).toEqual(before.phases.map((p) => p.id));
  expect(after.phases.every((p) => !p.starts_at && !p.until)).toBe(true);
  expect(after.next_at).toBeNull();
});

it("手动场重排后仍显示当前步骤，保存后立即读到按实例突出和主按钮", async () => {
  const plan = await publish();
  const fields = steps(plan, 2);
  const [current, next] = fields;
  const activity_id = activity.id;
  const guide = {
    ...current!.guide,
    focus: [],
    focus_ids: [activity_id],
    button: { activity_id, label: "主会场签到", target: "checkin" as const },
  };
  const incoming = [next!, { ...current!, guide }];
  expect((await save(plan, incoming)).status).toBe(409);
  expect((await save(plan, incoming, plan.current_phase!)).status).toBe(200);
  const home = await server.service.memberHome(peer, plan.event_id);
  expect(home?.current_phase).toBe(plan.current_phase);
  expect(home?.phases[1]?.guide).toEqual(guide);
});

it("成员直接看步骤不返回实例编号和自定义入口名称，管理者保留原稿", async () => {
  const plan = await publish();
  const input: EventPhase[] = steps(plan, 3);
  const named = { label: "临时签到台", target: "checkin" as const };
  const signed = { ...named, activity_id: activity.id };
  input[0]!.guide!.button = signed;
  input[1]!.guide!.steps = [named];
  input[2]!.guide!.focus_ids = [activity.id];
  expect((await save(plan, input, plan.current_phase!)).status).toBe(200);
  const visible = await server.call(peer, "GET", plan.event_id + "/phases");
  expect(visible.status).toBe(200);
  const body = await visible.text();
  expect(body).not.toContain(activity.id);
  expect(body).not.toContain(named.label);
  expect((await server.service.phases(owner, plan.event_id)).phases).toEqual(input);
});

it("普通场发布后改类型不删除当前步骤、不清空手动切换，新镜头仍生效", async () => {
  const draft = await server.service.create(owner, riverStudio);
  await server.service.publish(owner, draft.id);
  const initial = await server.service.phases(owner, draft.id);
  const before = await jump(initial, initial.phases[1]!.id);
  await server.service.update(owner, draft.id, { kind: "casual" });
  const updated = await server.service.phases(peer, draft.id);
  expect(updated.current_phase).toBe(before.current_phase);
  expect(updated.manual_phase).toBe(before.manual_phase);
  expect((await server.service.phases(owner, draft.id)).phases).toEqual(before.phases);
  expect(updated.phases).toEqual(memberPhases(before));
  expect((await server.service.context(draft.id))?.profile.lens.lens).toBe("casual");
  await server.service.update(owner, draft.id, { capacity: 206 });
  expect((await server.service.phases(peer, draft.id)).phases).toEqual(memberPhases(before));
  await server.service.update(owner, draft.id, { kind: "hackathon" });
  const restored = await server.service.phases(peer, draft.id);
  expect((await server.service.phases(owner, draft.id)).phases).toEqual(before.phases);
  expect(restored.phases).toEqual(memberPhases(before));
  expect(restored.manual_phase).toBe(before.manual_phase);
  expect((await server.service.context(draft.id))?.profile.lens.lens).toBe("hackathon");
});

it("提前结束后仅改人数或面向人群，不按缩短后的时间重验，不回到原现场步骤", async () => {
  const draft = await server.service.create(owner, riverStudio);
  await server.service.publish(owner, draft.id);
  const before = await server.service.phases(owner, draft.id);
  await server.service.endNow(owner, draft.id);
  const finished = await server.service.phases(peer, draft.id);
  expect(finished.current_phase).toBe("after");
  await server.service.update(owner, draft.id, { capacity: 227 });
  await server.service.update(owner, draft.id, { audience: "社区伙伴" });
  const after = await server.service.phases(peer, draft.id);
  expect(after.current_phase).toBe(finished.current_phase);
  expect(after.ended).toBe(true);
  expect((await server.service.phases(owner, draft.id)).phases).toEqual(before.phases);
  expect(after.phases).toEqual(memberPhases(before));
  expect((await server.service.context(draft.id))?.profile).toMatchObject({
    size: 227,
    audience: "社区伙伴",
  });
  await expect(
    server.service.update(owner, draft.id, { ends_at: times.end }),
  ).rejects.toMatchObject({ code: "conflict" });
});

it("直接读取时段也裁去已关闭的引导和目标，管理者原稿不变", async () => {
  const event = await server.service.create(owner, riverStudio);
  await server.service.publish(owner, event.id);
  const original = await server.service.phases(owner, event.id);
  await server.service.update(owner, event.id, {
    settings: { entrances: { people: false, profile: false } },
  });
  const visible = await server.service.phases(peer, event.id);
  for (const step of visible.phases) {
    expect(step.goal).toBe("");
    expect(JSON.stringify(step.guide ?? {})).not.toMatch(/"target":"(?:recommend|profile)"/u);
  }
  expect((await server.service.phases(owner, event.id)).phases).toEqual(original.phases);
});
