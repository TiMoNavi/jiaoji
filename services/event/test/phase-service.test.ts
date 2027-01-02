import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { expect, it, beforeAll, beforeEach, afterAll } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import { outbox, type Db } from "@jiaoji/db";
import { PhaseSchedule, type EventKind } from "@jiaoji/schema";
import { eventProfiles, events } from "../src/db";
import { buildEventProfile } from "../src/defaults";
import { advanceDuePhases } from "../src/phases/advance";
import { owner, peer, admin, phaseServer } from "./fixtures/phase-app";
import {
  legacyCasualProfile,
  legacyDinner,
  riverStudio,
  times,
  slots,
} from "./fixtures/phase-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let now: string;
let server: ReturnType<typeof phaseServer>;
const clock = () => new Date(now);

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  server = phaseServer(db, clock);
}, 60000);
afterAll(async () => memory?.pg.close());
beforeEach(() => {
  now = times.before;
});

async function create(kind: EventKind = "hackathon") {
  const draft = await server.service.create(owner, { ...riverStudio, kind });
  return draft.id;
}
async function live() {
  const id = await create();
  await server.service.publish(owner, id);
  return id;
}
const path = (id: string) => id + "/phases";
async function read(id: string, actor = owner) {
  const res = await server.call(actor, "GET", path(id));
  expect(res.status).toBe(200);
  return PhaseSchedule.parse(await res.json());
}
const save = (id: string, plan: PhaseSchedule, extra = {}) =>
  server.call(owner, "PUT", path(id), {
    revision: plan.revision,
    time_zone: plan.time_zone,
    template_id: plan.template_id,
    phases: plan.phases,
    ...extra,
  });
const change = (id: string, revision: number, phase_id: string | null, actor = owner) =>
  server.call(actor, "POST", path(id) + "/switch", { phase_id, revision });
const historyFor = (id: string) =>
  db
    .select()
    .from(eventProfiles)
    .where(eq(eventProfiles.eventId, id))
    .orderBy(eventProfiles.version);
const changes = async (id: string) =>
  db
    .select({ data: outbox.payload })
    .from(outbox)
    .where(and(eq(outbox.key, id), eq(outbox.topic, "event.phase.changed")))
    .orderBy(outbox.id);

it("当前步骤不变时也提醒其他管理页重读，失败的保存不产生消息", async () => {
  const id = await create("custom");
  const plan = await read(id);
  expect((await save(id, plan, { time_zone: "America/New_York" })).status).toBe(200);
  expect((await save(id, plan)).status).toBe(409);
  await server.service.update(owner, id, { title: "纸艺体验日" });
  const messages = await db
    .select({ payload: outbox.payload })
    .from(outbox)
    .where(and(eq(outbox.key, id), eq(outbox.topic, "event.settings.changed")));
  expect(messages).toEqual([{ payload: { event_id: id } }, { payload: { event_id: id } }]);
  expect(await changes(id)).toEqual([]);
});

it("只能主办方编辑，草稿可预览，普通成员只在入场后读本场时段", async () => {
  const id = await create("custom");
  const plan = await read(id);
  expect(plan.phases).toHaveLength(5);
  expect((await server.call(peer, "GET", path(id))).status).toBe(404);
  expect((await change(id, plan.revision, "during")).status).toBe(409);
  expect((await save(id, plan, { time_zone: "Unknown/Bad" })).status).toBe(422);
  expect((await save(id, plan, { time_zone: "America/New_York" })).status).toBe(200);
  expect((await save(id, plan)).status).toBe(409);
  await server.service.publish(owner, id);
  const published = await read(id, peer);
  expect(published.time_zone).toBe("America/New_York");
  expect((await server.call(randomUUID(), "GET", path(id))).status).toBe(404);
  expect((await change(id, published.revision, "checkin", peer)).status).toBe(404);
  expect((await change(id, published.revision, "checkin", admin)).status).toBe(200);
  expect(await server.service.context(id)).toMatchObject({ current_phase: "checkin" });
});

it("时段表拦交叠，改人数不覆盖原目标、指南和自定义时段", async () => {
  const id = await live();
  const plan = await read(id);
  plan.phases[2]!.starts_at = times.opens;
  expect((await save(id, plan)).status).toBe(422);
  plan.phases[2]!.starts_at = times.second;
  plan.phases[2]!.label = "创作";
  plan.phases[2]!.guide!.headline = "完成演示";
  plan.phases[2]!.goal = "找懂材料的朋友";
  expect((await save(id, plan)).status).toBe(200);
  await server.service.update(owner, id, { capacity: 252 });
  const updated = await read(id);
  expect(updated.phases[2]).toEqual(plan.phases[2]);
  expect(updated.profile_version).toBeGreaterThan(plan.profile_version);
  expect(await changes(id)).toHaveLength(0);
});

it("读请求和定时推进同抢边界只通知一次，旧请求不能改回去", async () => {
  const id = await live();
  const plan = await read(id);
  now = times.opens;
  await Promise.all([advanceDuePhases(db, clock), server.service.context(id), read(id, peer)]);
  const switched = await read(id);
  expect(switched.current_phase).toBe("team");
  expect(switched.revision).toBe(plan.revision + 1);
  expect(await changes(id)).toEqual([
    { data: { event_id: id, phase_id: "team", phase_version: switched.revision } },
  ]);
  expect((await change(id, plan.revision, "build")).status).toBe(409);
  const results = await Promise.all([
    change(id, switched.revision, "demo"),
    change(id, switched.revision, "demo"),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await changes(id)).toHaveLength(2);
  now = times.second;
  await advanceDuePhases(db, clock);
  const manual = await read(id);
  expect(manual.current_phase).toBe("demo");
  expect((await change(id, manual.revision, null)).status).toBe(200);
  expect(await server.service.context(id)).toMatchObject({
    current_phase: "build",
    phase_version: manual.revision + 1,
  });
  expect(await changes(id)).toHaveLength(3);
});

it("未换段不多发，结束压过手动，刚到终点和结束后均不能重开", async () => {
  const id = await live();
  const initial = await read(id);
  await change(id, initial.revision, "signup");
  expect(await changes(id)).toHaveLength(0);
  now = times.end;
  const end = await read(id);
  expect(end).toMatchObject({
    ended: true,
    current_phase: "after",
    manual_phase: null,
    next_at: null,
  });
  expect((await change(id, end.revision, "team")).status).toBe(409);
  await advanceDuePhases(db, clock);
  expect(await changes(id)).toHaveLength(1);
});

it("提前结束立即切到回顾，不能通过旧开关重新打开", async () => {
  const id = await live();
  now = times.second;
  const plan = await read(id);
  expect((await change(id, plan.revision, "demo")).status).toBe(200);
  await server.service.endNow(owner, id);
  const end = await read(id);
  expect(end.current_phase).toBe("after");
  expect((await change(id, end.revision, null)).status).toBe(409);
  expect((await changes(id)).at(-1)?.data).toMatchObject({ phase_id: "after" });
});

it.each(["academic", "custom"] as const)("旧 %s 保留原版，主办方确认才升级", async (kind) => {
  const id = await create(kind);
  const raw = buildEventProfile({ kind, audience: "老朋友", capacity: 50, version: 1 });
  const old =
    kind === "academic"
      ? legacyDinner
      : raw.phases.filter((p) => ["pre", "during", "after"].includes(p.id));
  const original = { ...raw, phases: old, template_id: undefined, phase_source: undefined };
  await db.update(events).set({ status: "published" }).where(eq(events.id, id));
  await db.insert(eventProfiles).values({ eventId: id, version: 1, profile: original });
  const plan = await read(id);
  expect(plan.legacy).toBe(true);
  expect(plan.phases).toEqual(old);
  expect(plan.upgrade_preview).toHaveLength(5);
  const member = await read(id, peer);
  expect(member.upgrade_preview).toBeUndefined();
  expect(member.phases.every((phase) => !phase.guide)).toBe(true);
  expect(member.phases.map((phase) => phase.id)).toEqual(old.map((phase) => phase.id));
  expect((await save(id, plan, { phases: plan.upgrade_preview })).status).toBe(409);
  expect(
    (await save(id, plan, { phases: plan.upgrade_preview, confirm_upgrade: true })).status,
  ).toBe(200);
  expect((await read(id)).legacy).toBe(false);
  const history = await historyFor(id);
  expect(history).toHaveLength(2);
  expect(history[0]?.profile.phases).toEqual(old);
  expect((await server.service.context(id))?.location).toBe(riverStudio.location);
});

it.each(Object.keys(slots) as (keyof typeof slots)[])(
  "主办方可预览 %s，逐段手动切换后恢复自动",
  async (template) => {
    const kind = template === "academy" ? "custom" : template;
    const id = await create(kind);
    const initial = await read(id);
    const preview = buildEventProfile({
      kind,
      template,
      version: 1,
      capacity: null,
      audience: "测试",
      start: riverStudio.starts_at!,
      end: riverStudio.ends_at!,
    });
    expect(
      (await save(id, initial, { template_id: template, phases: preview.phases })).status,
    ).toBe(200);
    await server.service.publish(owner, id);
    let guide = await read(id);
    for (const target of slots[template]) {
      expect((await change(id, guide.revision, target)).status).toBe(200);
      guide = await read(id, peer);
      expect(guide.current_phase).toBe(target);
      expect((await server.service.context(id))?.profile.template_id).toBe(template);
    }
    expect((await change(id, guide.revision, null)).status).toBe(200);
    expect((await read(id, peer)).current_phase).toBe(slots[template][0]);
    expect(await changes(id)).toHaveLength(5);
  },
);

it("空档亮原主线却显示自由交流，抢在定时任务前提交的旧命令会被拒绝", async () => {
  const id = await live();
  const initial = await read(id);
  initial.phases[1]!.until = "2027-04-12T03:00:00Z";
  const saved = await save(id, initial);
  const revision = PhaseSchedule.parse(await saved.json()).revision;
  now = times.opens;
  expect((await change(id, revision, "demo")).status).toBe(409);
  const transition = await read(id);
  now = "2027-04-12T03:00:00Z";
  const gap = await read(id);
  expect(gap).toMatchObject({ current_phase: "team", in_gap: true });
  expect(Date.parse(gap.next_at!)).toBe(Date.parse(times.second));
  expect(gap.revision).toBeGreaterThan(transition.revision);
  expect(await changes(id)).toHaveLength(1);
  now = times.second;
  expect((await read(id)).current_phase).toBe("build");
  expect(await changes(id)).toHaveLength(2);
});

it("自定义时段与新的活动时间冲突，整次修改回滚", async () => {
  const id = await live();
  const initial = await read(id);
  initial.phases[1]!.label = "自由组队";
  expect((await save(id, initial)).status).toBe(200);
  const before = await server.service.context(id);
  await expect(
    server.service.update(owner, id, { location: "不该保存的地点", starts_at: times.third }),
  ).rejects.toMatchObject({ code: "validation_failed" });
  expect(await server.service.context(id)).toEqual(before);
  expect((await read(id)).phases[1]?.label).toBe("自由组队");
});

it("旧休闲局按默认步骤发布后改期，主办方和参加者仍读到原打卡和抽奖引导", async () => {
  const id = await create("casual");
  await server.service.publish(owner, id);
  const profile = legacyCasualProfile((await server.service.context(id))!.profile);
  expect(profile.phase_source).toBe("default");
  await db.update(eventProfiles).set({ profile }).where(eq(eventProfiles.eventId, id));
  const guides = profile.phases.map((phase) => phase.guide);
  await server.service.update(owner, id, { starts_at: times.second });
  const plan = await read(id);
  expect(plan.profile_version).toBeGreaterThan(profile.version);
  expect(plan.phases[1]?.starts_at).not.toBe(profile.phases[1]?.starts_at);
  expect(plan.phases.map((phase) => phase.guide)).toEqual(guides);
  expect((await server.service.memberHome(peer, id))?.phases).toEqual(plan.phases);
  expect((await historyFor(id))[0]?.profile).toEqual(profile);
});

it("旧休闲局沿用主办方的时间与主线，破冰按钮和原广场步骤改为现场问答，不改写历史", async () => {
  const id = await create("casual");
  const plan = await read(id);
  const phase = plan.phases[1]!;
  // 模拟缺少时段属性的旧档案，新版同名指引保留主办方的选择。
  delete phase.period;
  delete phase.layout;
  const guide = phase.guide!;
  guide.headline = "和新朋友聊聊你的手作";
  guide.steps[1] = { target: "plaza", label: "看看破冰怎么玩" };
  guide.steps[2] = { target: "plaza", label: "和身边的人互相介绍" };
  guide.button = { target: "checkin", label: "去签到" };
  expect((await save(id, plan)).status).toBe(200);
  await server.service.publish(owner, id);
  now = times.opens;
  const home = await server.service.memberHome(peer, id);
  expect(home?.current_phase).toBe("icebreak");
  expect(home?.phases).toEqual((await read(id)).phases);
  const member = await read(id, peer);
  expect(member.phases[1]?.guide).toBeUndefined();
  expect(member.phases[1]).toEqual({ ...home?.phases[1], guide: undefined });
  const shown = home?.phases[1];
  expect(shown?.starts_at).toBe(phase.starts_at);
  expect(shown?.guide?.headline).toBe(guide.headline);
  expect(shown?.guide?.button).toEqual({ target: "icebreaker", label: "玩破冰问答" });
  expect(shown?.guide?.steps.map((step) => step.target)).toEqual([
    "checkin",
    "icebreaker",
    "icebreaker",
  ]);
  const history = await historyFor(id);
  expect(history.at(-1)?.profile.phases[1]?.guide).toEqual(guide);
});

it("只有定时现场时，第一步开始前不提前进入，开始后只通知一次", async () => {
  const id = await create();
  const plan = await read(id);
  const first = { ...plan.phases[1]!, id: "atelier", starts_at: times.opens };
  expect((await save(id, plan, { phases: [first] })).status).toBe(200);
  await server.service.publish(owner, id);
  expect(await read(id)).toMatchObject({
    current_phase: null,
    next_at: new Date(times.opens).toISOString(),
    ended: false,
  });
  expect(await changes(id)).toHaveLength(0);
  now = times.opens;
  await Promise.all([advanceDuePhases(db, clock), read(id, peer)]);
  expect((await read(id)).current_phase).toBe(first.id);
  expect(await changes(id)).toHaveLength(1);
});

function delayedPlan(plan: PhaseSchedule) {
  const at = (hour: number) => new Date(Date.parse(times.end) + hour * 3600000).toISOString();
  const live = { ...plan.phases[3]!, id: "last_live" };
  const first = { ...plan.phases[4]!, id: "stories", starts_at: at(1), until: at(2) };
  const second = { ...plan.phases[4]!, id: "films", starts_at: at(3) };
  return { phases: [live, first, second], at };
}

async function delayed(id: string) {
  const plan = await read(id);
  const { phases, at } = delayedPlan(plan);
  expect((await save(id, plan, { phases })).status).toBe(200);
  await server.service.publish(owner, id);
  return at;
}

it("活动到点只读，间隙保留上一段，多段回顾按各自的开始和结束刷新", async () => {
  const id = await create();
  const at = await delayed(id);
  now = times.third;
  const opened = await read(id);
  expect((await change(id, opened.revision, "films")).status).toBe(200);
  now = times.end;
  const ended = await read(id);
  expect(ended).toMatchObject({
    ended: true,
    current_phase: "last_live",
    in_gap: true,
    next_at: at(1),
    manual_phase: null,
  });
  expect((await change(id, ended.revision, "stories")).status).toBe(409);
  expect((await save(id, ended)).status).toBe(409);
  now = at(1);
  await advanceDuePhases(db, clock);
  expect(await read(id, peer)).toMatchObject({
    ended: true,
    current_phase: "stories",
    in_gap: false,
    next_at: at(2),
  });
  now = at(2);
  expect(await read(id, peer)).toMatchObject({
    current_phase: "stories",
    in_gap: true,
    next_at: at(3),
  });
  now = at(3);
  expect(await server.service.memberHome(peer, id)).toMatchObject({
    ended: true,
    current_phase: "films",
    phase_gap: false,
    next_phase_at: null,
  });
});
