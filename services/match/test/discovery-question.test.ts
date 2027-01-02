import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { AppError, createApp } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createDiscovery } from "../src/discovery";
import { createDiscoveryModule } from "../src/discovery/routes";
import type { ChatFn } from "../src/models";
import { sample, type Situation } from "./fixtures/discovery";
import { fact, needs } from "./fixtures/evidence-input";

let database: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  database = await createTestDb();
}, 60_000);
afterAll(async () => {
  await database.pg.close();
});

const origin = "https://cloud.invalid";
const headers = { Origin: origin, Cookie: "fictional", "Content-Type": "application/json" };
const question = "乔木做过哪些事？";
const answer = "TA 在《拐角导航》中调试过室内定位漂移。";
const checked = JSON.stringify({ unsupported: [] });

async function setup(change?: (s: Situation) => void) {
  const demo = sample(database.db as unknown as Db);
  const { s, policy } = demo;
  change?.(s);
  const chat = vi.fn<ChatFn>(async ({ label }) => ({
    content: label === "追问回答" ? answer : checked,
    usage: { prompt: 13, completion: 4 },
  }));
  const service = createDiscovery({ ...policy, chat });
  const auth = async (request: Request) => (request.headers.has("Cookie") ? s.actor : null);
  const { app } = createApp([createDiscoveryModule(service, auth, origin)]);
  const feed = await service.discover(s.actor, s.eventId, {});
  const row = feed.items.find((item) => item.kind === "person");
  if (row?.kind !== "person") throw new Error("缺少人物卡片");
  const key = row.person.recommendation_id;
  const path = "/api/match/events/" + s.eventId + "/recommendations/" + key + "/question";
  const body = { question, ids: [s.target] };
  const post = (patch = {}, init: RequestInit = {}, route = path) =>
    app.request(route, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...body, ...patch }),
      ...init,
    });
  return { ...demo, key, chat, path, post };
}

function restricted(s: Situation) {
  s.needs.set(s.target, needs("只给推荐的路线图", true));
  for (const person of [s.me, s.other]) {
    person.rank.push(fact("只作排序"));
    person.cite.push(fact("没有获准排序"));
    Object.assign(person, {
      organizer_answers: ["只给主办方的尺码"],
      contacts: ["本人私密联系渠道"],
    });
    const forbidden = [
      { ...fact("联系账号"), block: "contact" },
      fact("邮件地址 person@example.invalid"),
      { ...fact("想借纸笔"), block: "seeking" },
    ];
    person.rank.push(...forbidden);
    person.cite.push(...forbidden);
  }
}

it("刷卡不叫模型；云朵只提取当次许可引用的已发布画像，核对和回答都记在提问人名下", async () => {
  const { s, chat, post, journal, claim } = await setup(restricted);
  expect(chat).not.toHaveBeenCalled();
  const response = await post();
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(await response.json()).toEqual({ answer, grounded: true });
  expect(claim).toHaveBeenCalledTimes(1);
  expect(chat.mock.calls.map(([call]) => call.label)).toEqual(["追问回答", "文案核对"]);
  for (const [call] of chat.mock.calls) {
    expect(call.user).toContain("第1位做过哪些事");
    expect(call.user).toContain("调试过室内定位漂移");
    expect(call.user).toContain("绘制过分层路线图");
    expect(call.user).not.toMatch(
      /乔木|只给推荐|只作排序|没有获准排序|尺码|联系账号|私密联系渠道|example|想借纸笔/,
    );
    for (const id of [s.target, s.actor, s.eventId]) expect(call.user).not.toContain(id);
  }
  expect(await journal.usage(s.actor, s.eventId)).toMatchObject({ calls: 2, totalTokens: 34 });
  expect((await journal.usage(s.target, s.eventId)).calls).toBe(0);
});

it("同源登录且仅限当前推荐的本人，拒绝多个人、透传资料、空问题和联系方式", async () => {
  const { s, post, path, key, chat } = await setup();
  expect((await post({}, { headers: { Origin: origin } })).status).toBe(401);
  expect(
    (await post({}, { headers: { ...headers, Origin: "https://others.invalid" } })).status,
  ).toBe(403);
  for (const input of [
    { ids: [s.target, randomUUID()] },
    { question: "  " },
    { question: "谁".repeat(61) },
    { about_me: "不应采纳" },
  ])
    expect((await post(input)).status).toBe(422);
  expect((await post({ question: "能帮我吗？联系我 person@example.invalid" })).status).toBe(400);
  expect((await post({ ids: [randomUUID()] })).status).toBe(409);
  expect((await post({}, {}, path.replace(key, randomUUID()))).status).toBe(409);
  expect((await post({}, {}, path.replace(s.eventId, randomUUID()))).status).toBe(409);
  expect(chat).not.toHaveBeenCalled();
});

it.each(["重新入场", "未发布", "过期", "换阶段", "停止引用"])(
  "%s 后旧卡不能发起新提问",
  async (reason) => {
    const { s, chat, post } = await setup();
    if (reason === "重新入场") s.members[1]!.admission_id = randomUUID();
    if (reason === "未发布") s.published = false;
    if (reason === "过期") s.ended = true;
    if (reason === "换阶段") s.event.phase_version = 12;
    if (reason === "停止引用") s.other.cite = [];
    expect((await post()).status).toBe(reason === "未发布" ? 403 : 409);
    expect(chat).not.toHaveBeenCalled();
  },
);

it.each(["追问回答", "文案核对"])("%s 中途对方撤回，立即停下且不返回内容", async (step) => {
  const { s, chat, post, journal } = await setup();
  chat.mockImplementation(async ({ label }) => {
    if (label === step) s.people = [s.me];
    return { content: label === "追问回答" ? answer : checked };
  });
  const reply = await post();
  expect(reply.status).toBe(409);
  expect(await reply.text()).not.toContain(answer);
  const calls = step === "追问回答" ? 1 : 2;
  expect(chat).toHaveBeenCalledTimes(calls);
  expect(await journal.usage(s.actor, s.eventId)).toMatchObject({ calls, missing: calls });
});

it("无依据时按原对话规则只展示 TA 自己写的文字，模型错误也计入用量", async () => {
  const { s, chat, post, journal } = await setup(restricted);
  chat.mockRejectedValue(new Error("服务暂时不可用"));
  const response = await post();
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result).toEqual({
    grounded: false,
    answer: expect.stringContaining("调试过室内定位漂移"),
  });
  expect(JSON.stringify(result)).not.toMatch(/只给推荐|只作排序|尺码|example|想借纸笔/);
  expect(await journal.usage(s.actor, s.eventId)).toMatchObject({ calls: 2, missing: 2 });
});

it("用量写不进去时不再付费重问，用户可以稍后重试", async () => {
  const { journal, post, chat } = await setup();
  vi.spyOn(journal, "recordUsage").mockRejectedValueOnce(
    new AppError("unavailable", "暂时无法核对推荐记录，请稍后重试"),
  );
  const response = await post();
  expect(response.status).toBe(503);
  expect(chat).toHaveBeenCalledTimes(1);
  expect(await response.text()).not.toContain(answer);
});

it("提问人已跳到别的卡片时，中止后续模型调用", async () => {
  const controller = new AbortController();
  const { post, chat } = await setup();
  chat.mockImplementationOnce(async () => {
    controller.abort();
    return { content: answer };
  });
  const response = await post({}, { signal: controller.signal });
  expect(response.status).toBe(409);
  expect(chat).toHaveBeenCalledTimes(1);
  expect(await response.text()).not.toContain(answer);
});

it("云朵只用本场允许公开的称呼，原账号改名不影响提问，收回画像后立即失效", async () => {
  const { sources, chat, post } = await setup();
  sources.identity.cards.mockRejectedValue(new Error("不应读取账号"));
  expect((await post()).status).toBe(200);
  expect(sources.identity.cards).not.toHaveBeenCalled();
  for (const [call] of chat.mock.calls) expect(call.user).not.toContain("乔木");
  chat.mockClear();
  const original = sources.profiles.matchPage;
  vi.spyOn(sources.profiles, "matchPage").mockImplementationOnce(async ({ pub_no }) =>
    original({ pub_no: pub_no + 1 }),
  );
  expect((await post()).status).toBe(409);
  expect(chat).not.toHaveBeenCalled();
});

it.each([0, 1])("单卡提问最后取证时第 %i 位成员重新入场，不交付过期答案", async (index) => {
  const { s, post, chat, policy } = await setup();
  const page = policy.sources.profiles.matchPage;
  policy.sources.profiles.matchPage = async (input) => {
    const result = await page(input);
    if (chat.mock.calls.at(-1)?.[0].label === "文案核对") {
      s.members[index]!.admission_id = randomUUID();
    }
    return result;
  };
  const response = await post();
  expect(chat).toHaveBeenCalledTimes(2);
  expect(response.status).toBe(409);
  expect(await response.text()).not.toContain(answer);
});
