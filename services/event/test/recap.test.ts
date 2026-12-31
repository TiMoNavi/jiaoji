import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createApp } from "@jiaoji/server";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { EventRecap, type RecapFacts } from "@jiaoji/schema";
import { createEventModule, createModelDrafter } from "../src";
import type { EventSignups } from "../src/service";
import { admin, owner, peer, phaseServer } from "./fixtures/phase-app";
import { riverStudio, times } from "./fixtures/phase-samples";

const origin = "https://recap.invalid";
const clock = () => new Date(times.end);
const facts: RecapFacts = { sessions: 3, attendees: 18, projects: 5 };
const chosen = '{"text":["1B","3A","2B","4A","5B"]}';
const heading = "“河岸共创日”回顾\n\n";
const template =
  "本次活动已结束。\n\n活动期间，日程上安排了 3 个环节。本场有 18 人签到。作品墙上展出了 5 件作品。\n\n谢谢每一位到场的朋友，期待下次见面！";
let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

function model() {
  const onUsage = vi.fn();
  const request = vi.fn<typeof fetch>(async () =>
    Response.json({ choices: [{ message: { content: chosen } }] }),
  );
  const drafter = createModelDrafter({
    model: "sample",
    key: "",
    baseUrl: origin,
    request,
    onUsage,
  });
  return { request, drafter, onUsage };
}

function signups(session: { authorized: boolean }): EventSignups {
  return {
    membership: async ({ event_id, user_id }) => ({
      member: {
        event_id,
        role: user_id === owner ? "organizer" : "member",
        joined_at: null,
        state: "active",
        duties: user_id === admin && session.authorized ? ["admin"] : [],
      },
    }),
    memberships: async () => ({ items: [] }),
    roles: async () => ({ roles: [] }),
    counts: async () => ({ items: [] }),
    organizers: async () => ({ ids: [owner] }),
    found: async () => ({}),
    drop: async () => ({}),
    admitPending: async () => ({}),
  };
}

function scene(enabled = true, now = clock) {
  const ai = model();
  const status = async () => ({ created: true, activities: [], issues: [] });
  const recapFacts = vi.fn(async () => ({ ...facts }));
  const session = { signedIn: admin, authorized: true };
  const module = createEventModule(db, async () => session.signedIn, origin, {
    clock: now,
    drafter: enabled ? ai.drafter : undefined,
    cards: async () => new Map(),
    activities: {
      applyPreset: status,
      copyConfiguration: status,
      presetStatus: status,
      recapFacts,
    },
    rosters: { enrollment: async () => ({ configured: true, ready: true, admits: true }) },
    signups: signups(session),
  });
  const { app } = createApp([module.register]);
  const call = (id: string, body = {}, from = origin) =>
    app.request(origin + "/api/events/" + id + "/recap", {
      method: "POST",
      headers: { origin: from, "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  return { ...ai, call, session, recapFacts };
}

async function published() {
  const { service } = phaseServer(db, clock);
  const { id } = await service.create(owner, riverStudio);
  await service.publish(owner, id);
  return { id, service };
}

it("无内容的 POST 流也能起草，错误格式和非空参数仍然拒绝", async () => {
  const { id } = await published();
  const api = scene(false);
  expect((await api.call(id, "")).status).toBe(200);
  expect((await api.call(id, " ")).status).toBe(400);
  expect((await api.call(id, "null")).status).toBe(422);
  expect((await api.call(id, { bio: "自带材料" })).status).toBe(422);
});

it("只将三个核实过的数字给模型，改稿和确认发送前不改公告、不发通知", async () => {
  const { service, id } = await published();
  const api = scene();
  const messages = () => db.select().from(outbox).where(eq(outbox.key, id));
  const before = await messages();
  const response = await api.call(id);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(EventRecap.parse(await response.json())).toEqual({
    source: "ai",
    text:
      heading +
      "这次活动告一段落了，一起来回顾一下吧。\n\n本场有 18 人签到。活动时段内共有 3 个环节。作品墙上展出了 5 件作品。\n\n感谢大家的关注，我们下次再见！",
  });
  const body = String(api.request.mock.calls[0]![1]?.body);
  for (const secret of [
    id,
    admin,
    owner,
    riverStudio.title!,
    riverStudio.audience!,
    riverStudio.location!,
  ])
    expect(body).not.toContain(secret);
  expect(api.onUsage).toHaveBeenCalledWith(expect.objectContaining({ id: "event_recap" }));
  expect((await service.get(owner, id)).announcement).toBe("");
  expect(await messages()).toEqual(before);
});

it("只记录了签到时也可以起草，日程、作品和人数不会从别处补齐", async () => {
  const ai = model();
  ai.request.mockResolvedValueOnce(
    Response.json({ choices: [{ message: { content: '{"text":["1A","2A","3B"]}' } }] }),
  );
  const single = await ai.drafter.recap({ sessions: 0, attendees: 8, projects: 0 });
  expect(single).toEqual({
    source: "ai",
    text: "本次活动已结束。\n\n本场有 8 人签到。\n\n感谢大家的关注，我们下次再见！",
  });
  expect(String(ai.request.mock.calls[0]![1]?.body)).not.toMatch(/个环节|件作品/u);
});

it("日程有记录但有效签到已变零，不把历史记录说成从未签到", async () => {
  const ai = model();
  ai.request.mockResolvedValueOnce(
    Response.json({ choices: [{ message: { content: '{"text":["1A","2B","3B","4A"]}' } }] }),
  );
  const result = await ai.drafter.recap({ sessions: 2, attendees: 0, projects: 0 });
  expect(result.source).toBe("ai");
  expect(result.text).toContain("目前没有可核实的签到记录");
  expect(result.text).not.toMatch(/没有人签到|到场的朋友/u);
  expect(String(ai.request.mock.calls[0]![1]?.body)).not.toMatch(/没有人签到|到场的朋友/u);
});

it("同一份真实材料可以选出不同的开场、侧重、句式和结尾，数字相同", async () => {
  const ai = model();
  const first = await ai.drafter.recap(facts);
  ai.request.mockResolvedValueOnce(
    Response.json({ choices: [{ message: { content: '{"text":["1A","4B","2A","3B","5A"]}' } }] }),
  );
  const second = await ai.drafter.recap(facts);
  expect(first.source).toBe("ai");
  expect(second).toEqual({
    source: "ai",
    text: "本次活动已结束。\n\n大家在作品墙上展示了 5 件作品。活动期间，日程上安排了 3 个环节。这次共有 18 位朋友签到了。\n\n谢谢每一位到场的朋友，期待下次见面！",
  });
  expect(first.text).not.toBe(second.text);
});

it("草稿、取消、实际还没结束或不是管理者，不能提前取材或传入自己的资料", async () => {
  const { service } = phaseServer(db, () => new Date(times.before));
  const api = scene();
  const { id } = await service.create(owner, riverStudio);
  expect((await api.call(id)).status).toBe(409);
  await service.publish(owner, id);
  const early = scene(true, () => new Date(times.second));
  expect((await early.call(id)).status).toBe(409);
  expect(early.recapFacts).not.toHaveBeenCalled();
  expect((await api.call(id, facts)).status).toBe(422);
  expect((await api.call(id, {}, "https://other.invalid")).status).toBe(403);
  api.session.signedIn = peer;
  expect((await api.call(id)).status).toBe(404);
  api.session.signedIn = owner;
  await service.cancel(owner, id, { confirm: true });
  expect((await api.call(id)).status).toBe(409);
  expect(api.recapFacts).not.toHaveBeenCalled();
  expect(api.request).not.toHaveBeenCalled();
});

it("没有模型、没有签到记录、只有零人签到都给可编辑模板，限频同样管用", async () => {
  const { id } = await published();
  const api = scene(false);
  expect(await (await api.call(id)).json()).toMatchObject({
    source: "template",
    text: expect.stringContaining("18 人签到"),
  });
  const minimal = scene();
  minimal.recapFacts.mockResolvedValue({ sessions: 0, attendees: null, projects: 0 });
  expect(await (await minimal.call(id)).json()).toEqual({
    source: "template",
    text: heading + "本次活动已结束。\n\n谢谢大家的关注，期待下次见面！",
  });
  minimal.recapFacts.mockResolvedValue({ sessions: 0, attendees: 0, projects: 0 });
  expect(await (await minimal.call(id)).json()).toEqual({
    source: "template",
    text:
      heading + "本次活动已结束。\n\n当前可核实的签到人数为 0。\n\n谢谢大家的关注，期待下次见面！",
  });
  for (let index = 2; index < 10; index++) expect((await minimal.call(id)).status).toBe(200);
  expect((await minimal.call(id)).status).toBe(429);
  expect(minimal.request).not.toHaveBeenCalled();
});

it.each(["撤回管理员", "切换账号", "改变签到", "模型中断且权限变动"])(
  "模型等待期间%s，不能交回旧草稿",
  async (change) => {
    const api = scene();
    const { id } = await published();
    api.request.mockImplementationOnce(async () => {
      if (change === "改变签到") api.recapFacts.mockResolvedValue({ ...facts, attendees: 17 });
      else if (change === "切换账号") api.session.signedIn = owner;
      else api.session.authorized = false;
      if (change === "模型中断且权限变动") throw new Error("中断");
      return Response.json({ choices: [{ message: { content: chosen } }] });
    });
    const response = await api.call(id);
    expect([404, 409]).toContain(response.status);
    expect(await response.text()).not.toContain("18 人签到");
    expect(api.request).toHaveBeenCalledTimes(1);
  },
);

it("调用前再次核对，取材已经变化时不外发", async () => {
  const api = scene();
  api.recapFacts.mockResolvedValueOnce({ ...facts, projects: 0 });
  expect((await api.call((await published()).id)).status).toBe(409);
  expect(api.request).not.toHaveBeenCalled();
});

it.each(["服务中断", "重复编号", "捏造内容"])("模型%s后只给核准的固定模板", async (failure) => {
  const api = scene();
  api.request.mockImplementation(async () => {
    if (failure === "服务中断") throw new Error("超时");
    const text =
      failure === "重复编号" ? ["1B", "3A", "3B", "4A", "5B"] : "现场有一百人，合影已经上传";
    return Response.json({ choices: [{ message: { content: JSON.stringify({ text }) } }] });
  });
  const response = await api.call((await published()).id);
  expect(await response.json()).toEqual({
    source: "template",
    text: heading + template,
  });
  expect(api.request).toHaveBeenCalledTimes(failure === "服务中断" ? 1 : 2);
});
