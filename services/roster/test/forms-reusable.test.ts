import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { RegistrationReusable, type EventGate, type Membership } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { registrationAnswers } from "../src/db";
import { change, fixture } from "./fixtures/registration-form-api";
import { manager, many, member, owner, single, text } from "./fixtures/registration-form";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

const reusable = "/mine/reusable";
const empty = { user_id: owner.user_id, current: {}, previous: {} };
const role = {
  ...single,
  target: "role",
  label: "你的身份",
  options: [
    { id: "guest", label: "分享嘉宾" },
    { id: "creator", label: "创客" },
  ],
};
const skills = {
  ...many,
  target: "skills",
  label: "你会什么",
  options: [
    { id: "sensor", label: "传感器" },
    { id: "coding", label: "嵌入式" },
  ],
};
const shirt = { ...text, label: "衣服尺码" };
const roster = { ...text, id: "badge", prefill_field: "role", label: "名单身份" };
const contact = {
  ...text,
  id: "contact",
  target: "contact",
  label: "邮箱",
  contact_purpose: "通知集合地点",
};
const questions = [role, skills, shirt, roster, contact];
const answer = (question_id: string, value: string | string[]) => ({ question_id, value });
const answers = [
  answer(role.id, "creator"),
  answer(skills.id, ["coding", "sensor"]),
  answer(shirt.id, "仅主办方可见的尺码"),
  answer(roster.id, "不带入名单建议"),
  answer(contact.id, "workshop@example.invalid"),
];
const profile = { role: "创客", skills: ["传感器", "嵌入式"] };
type Form = ReturnType<typeof fixture>;

function eventGate(source: Form): EventGate {
  return {
    ...source.event,
    invite_code: null,
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    capacity: null,
    created_at: "2027-01-05T04:00:00.000Z",
  };
}

function activity(...previous: Form[]) {
  const api = fixture(db);
  const directory = [api, ...previous];
  const memberships = vi.fn(async ({ user_id }: { user_id: string }) => {
    const items: Membership[] = [];
    for (const { event, states } of directory) {
      const state = states.get(user_id);
      if (state)
        items.push({ event_id: event.id, state, role: "member", duties: [], joined_at: null });
    }
    return { items };
  });
  const gates = vi.fn(async ({ event_ids }: { event_ids: string[] }) => ({
    events: previous.filter((item) => event_ids.includes(item.event.id)).map(eventGate),
  }));
  Object.assign(api.signups, { memberships });
  Object.assign(api.events, { gates });
  const read = async () => {
    const response = await api.request("GET", reusable);
    expect(response.status).toBe(200);
    return RegistrationReusable.parse(await response.json());
  };
  return { ...api, read, memberships, gates };
}

async function enroll() {
  const api = activity();
  api.states.set(owner.user_id, "active");
  expect((await api.edit({ ...change, questions })).status).toBe(200);
  const body = { version: 1, submission_id: randomUUID(), answers };
  expect((await api.request("POST", "/mine/submit", { body })).status).toBe(200);
  return api;
}

it("只有当前入场本人可核对映射项，使用当时的选项文字，名单、联系方式和专用答案不外带", async () => {
  const { request, states, read, onboarding } = await enroll();
  const current = await request("GET", reusable, { invite: null });
  expect(current.status).toBe(200);
  expect(current.headers.get("Cache-Control")).toBe("no-store");
  expect(await current.json()).toEqual({ ...empty, current: profile });
  expect((await request("GET", reusable, { user: null })).status).toBe(401);
  expect((await request("GET", reusable + "?user_id=" + owner.user_id)).status).toBe(422);
  for (const user of [manager.user_id, member.user_id]) {
    expect(await (await request("GET", reusable, { user })).json()).toEqual({
      ...empty,
      user_id: user,
    });
  }
  for (const state of ["pending", "left"]) {
    states.set(owner.user_id, state);
    expect(await read()).toEqual(empty);
  }
  states.set(owner.user_id, "removed");
  expect((await request("GET", reusable)).status).toBe(403);
  expect(onboarding.saveOnboarding).not.toHaveBeenCalled();
});

it("跨场带出仍须本场邀请，不变更本场草稿；旧场被移出、撤回或下架后不再带出", async () => {
  const source = await enroll();
  const { request, read, gates } = activity(source);
  expect((await request("GET", reusable, { invite: null })).status).toBe(404);
  expect((await request("GET", reusable, { invite: "wrong" })).status).toBe(404);
  expect(await read()).toEqual({ ...empty, previous: profile });
  expect(gates).toHaveBeenCalledWith({ event_ids: [source.event.id] });
  expect(await (await request("GET", "/mine")).json()).toEqual({ enabled: false, complete: true });
  for (const state of ["removed", "left", "pending"]) {
    source.states.set(owner.user_id, state);
    expect(await read()).toEqual(empty);
  }
  source.states.set(owner.user_id, "active");
  source.event.status = "draft";
  expect(await read()).toEqual(empty);
});

it("旧场结束后未过保留期可带出，满 30 天、停止报名或无有效资格时不再读取", async () => {
  const source = await enroll();
  const { request, read, memberships, gates } = activity(source);
  source.event.ends_at = "2027-02-06T03:00:00.001Z";
  expect(await read()).toEqual({ ...empty, previous: profile });
  source.event.ends_at = "2027-02-06T03:00:00.000Z";
  expect(await read()).toEqual(empty);
  source.event.ends_at = null;
  source.event.admissions_closed = true;
  expect(await read()).toEqual(empty);
  gates.mockRejectedValueOnce(new Error("虚构活动服务异常"));
  expect((await request("GET", reusable)).status).toBe(503);
  memberships.mockRejectedValueOnce(new Error("虚构身份查询异常"));
  expect((await request("GET", reusable)).status).toBe(503);
});

it("本人草稿、只给主办方的旧答卷与名单建议都不会因后来配置了映射变成画像", async () => {
  const { edit, request, states, read, complete } = activity();
  states.set(owner.user_id, "active");
  const old = [{ ...text, label: "身份" }];
  await edit({ ...change, questions: old });
  const draft = { version: 1, answers: [answer(text.id, "上次专用答案")] };
  await request("PUT", "/mine/draft", { body: draft });
  expect(await read()).toEqual(empty);
  const body = { ...draft, submission_id: randomUUID() };
  expect((await request("POST", "/mine/submit", { body })).status).toBe(200);
  expect(await read()).toEqual(empty);
  await edit({ ...change, version: 1, questions: [{ ...old[0], target: "role" }] });
  expect(await complete()).toBe(false);
  expect(await read()).toEqual(empty);
  const next = { version: 2, answers: [answer(text.id, "新身份")] };
  expect((await request("PUT", "/mine/draft", { body: next })).status).toBe(200);
  expect(await read()).toEqual(empty);
});

it("几场活动分开保管，身份和技能各自取最近的有效提交，旧场不反写给新场", async () => {
  const older = await enroll();
  const newer = activity();
  newer.states.set(owner.user_id, "active");
  const questions = [{ ...text, target: "role", label: "现场身份" }];
  expect((await newer.edit({ ...change, questions })).status).toBe(200);
  const body = { version: 1, submission_id: randomUUID(), answers: [answer(text.id, "路演选手")] };
  expect((await newer.request("POST", "/mine/submit", { body })).status).toBe(200);
  await db
    .update(registrationAnswers)
    .set({ updatedAt: new Date("2027-03-06T03:00:00Z") })
    .where(eq(registrationAnswers.eventId, older.event.id));
  const target = activity(newer, older);
  const previous = { role: "路演选手", skills: profile.skills };
  expect(await target.read()).toEqual({ ...empty, previous });
  expect((await target.edit({ ...change, questions })).status).toBe(200);
  expect(await target.complete()).toBe(false);
  const mine = await target.request("GET", "/mine");
  expect(await mine.json()).toMatchObject({ sheet: null, prefill: [] });
  newer.states.set(owner.user_id, "removed");
  expect(await target.read()).toEqual({ ...empty, previous: profile });
});

it("资格在本次请求内变更时不返回本人资料，停止报名后仅可单独回看旧卷", async () => {
  const { request, event, memberships } = await enroll();
  memberships.mockResolvedValueOnce({ items: [] });
  const denied = await request("GET", reusable);
  expect(denied.status).toBe(403);
  expect(await denied.text()).not.toContain(profile.role);
  event.admissions_closed = true;
  expect((await request("GET", reusable)).status).toBe(409);
  expect((await request("GET", "/mine")).status).toBe(200);
});

it("题版停用或取消映射后不沿用，新增选答不改变原资料，联系方式用途变更需重答", async () => {
  const { edit, read, complete } = await enroll();
  const extra = { ...text, id: "other", required: false };
  await edit({ ...change, version: 1, questions: [...questions, extra] });
  expect(await read()).toEqual({ ...empty, current: profile });
  const updated = [role, { ...skills, active: false }, shirt, roster, contact];
  await edit({ ...change, version: 2, questions: updated });
  expect(await read()).toEqual({ ...empty, current: { role: profile.role } });
  const revised = { ...contact, contact_purpose: "用于接收活动照片" };
  await edit({ ...change, version: 3, questions: [role, shirt, roster, revised] });
  expect(await complete()).toBe(false);
  expect(await read()).toEqual(empty);
  await edit({ ...change, version: 4, questions: [], enabled: false });
  expect(await read()).toEqual(empty);
});

it("报名资料只能填安全文字，技能短答按项整理，存储异常不回送原回答", async () => {
  const { states, edit, request, event, read } = activity();
  states.set(owner.user_id, "active");
  const mapped = [
    { ...text, target: "role" },
    { ...text, id: "skill", target: "skills" },
  ];
  await edit({ ...change, questions: mapped });
  const send = (identity: string, skill: string) =>
    request("POST", "/mine/submit", {
      body: {
        version: 1,
        submission_id: randomUUID(),
        answers: [answer(text.id, identity), answer("skill", skill)],
      },
    });
  for (const value of ["user@example.invalid", "微信：demo_123", "甲".repeat(121)]) {
    expect((await send(value, "电路")).status).toBe(422);
    expect((await send("创客", value)).status).toBe(422);
  }
  expect((await send("创客", "传感器， 嵌入式")).status).toBe(200);
  expect(await read()).toEqual({ ...empty, current: profile });
  await db
    .update(registrationAnswers)
    .set({ answers: [answer(text.id, "x@example.invalid"), answer("skill", "焊接")] })
    .where(eq(registrationAnswers.eventId, event.id));
  expect(JSON.stringify(await read())).not.toContain("example.invalid");
});
