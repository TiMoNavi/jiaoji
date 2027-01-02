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
const written = "大家一起在河边捡了材料，做出 5 件作品，18 位朋友都辛苦了。";
const heading = "“河岸共创日”回顾\n\n";
const template =
  "这次一共来了 18 位朋友，谢谢大家把时间留给这里。我们一起走完了 3 个环节。作品墙上留下了 5 件作品，没看够的可以再去逛逛。";
const input = (facts: RecapFacts) => ({ title: "河岸共创日", about: "", type: "黑客松", facts });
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
    Response.json({ choices: [{ message: { content: JSON.stringify({ text: written }) } }] }),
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

it("只把活动公开信息、环节名和核实过的数字给模型，改稿和确认发送前不改公告、不发通知", async () => {
  const { service, id } = await published();
  const api = scene();
  const messages = () => db.select().from(outbox).where(eq(outbox.key, id));
  const before = await messages();
  const response = await api.call(id);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(EventRecap.parse(await response.json())).toEqual({
    source: "ai",
    text: heading + written,
  });
  const body = String(api.request.mock.calls[0]![1]?.body);
  for (const secret of [id, admin, owner, riverStudio.audience!, riverStudio.location!])
    expect(body).not.toContain(secret);
  expect(api.onUsage).toHaveBeenCalledWith(expect.objectContaining({ id: "event_recap" }));
  expect((await service.get(owner, id)).announcement).toBe("");
  expect(await messages()).toEqual(before);
});

it("没有的事不进材料，环节名照给，写得不一样也放行", async () => {
  const ai = model();
  const titled = { sessions: 2, session_titles: ["捡材料", "草地展示"], attendees: 0, projects: 0 };
  const text = "捡材料和草地展示都走完了，谢谢大家。";
  ai.request.mockImplementation(async () =>
    Response.json({ choices: [{ message: { content: JSON.stringify({ text }) } }] }),
  );
  expect(await ai.drafter.recap(input(titled))).toEqual({ source: "ai", text });
  const body = JSON.parse(String(ai.request.mock.calls[0]![1]?.body));
  expect(JSON.parse(body.messages[1].content)).toMatchObject({
    sessions: ["捡材料", "草地展示"],
    attendees: 0,
    projects: 0,
  });
  expect(body.messages[0].content).toContain("不要提");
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
    text: expect.stringContaining("来了 18 位朋友"),
  });
  const minimal = scene();
  minimal.recapFacts.mockResolvedValue({ sessions: 0, attendees: null, projects: 0 });
  expect(await (await minimal.call(id)).json()).toEqual({
    source: "template",
    text: heading + "谢谢大家来这一场。",
  });
  minimal.recapFacts.mockResolvedValue({ sessions: 0, attendees: 0, projects: 0 });
  expect(await (await minimal.call(id)).json()).toEqual({
    source: "template",
    text: heading + "谢谢大家来这一场。",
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
      return Response.json({
        choices: [{ message: { content: JSON.stringify({ text: written }) } }],
      });
    });
    const response = await api.call(id);
    expect([404, 409]).toContain(response.status);
    expect(await response.text()).not.toContain("18 位");
    expect(api.request).toHaveBeenCalledTimes(1);
  },
);

it("调用前再次核对，取材已经变化时不外发", async () => {
  const api = scene();
  api.recapFacts.mockResolvedValueOnce({ ...facts, projects: 0 });
  expect((await api.call((await published()).id)).status).toBe(409);
  expect(api.request).not.toHaveBeenCalled();
});

it.each(["服务中断", "编了数字", "编了人数", "留了联系方式"])(
  "模型%s时只给核准的底稿",
  async (failure) => {
    const api = scene();
    api.request.mockImplementation(async () => {
      if (failure === "服务中断") throw new Error("超时");
      const text =
        failure === "编了数字"
          ? "现场来了 300 人。"
          : failure === "编了人数"
            ? "现场有一百人，合影已经上传。"
            : "想看合影加我微信 wx:demo-33。";
      return Response.json({ choices: [{ message: { content: JSON.stringify({ text }) } }] });
    });
    const response = await api.call((await published()).id);
    expect(await response.json()).toEqual({
      source: "template",
      text: heading + template,
    });
    expect(api.request).toHaveBeenCalledTimes(failure === "服务中断" ? 1 : 2);
  },
);
