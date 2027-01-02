import { randomUUID } from "node:crypto";
import { createApp } from "@jiaoji/server";
import { creationDraftPath, type AutomationAccess, type CreationSource } from "@jiaoji/schema";
import { expect, it, vi } from "vitest";
import { creationRoutes, type CreationRoutesOptions } from "../src/creation-draft";

const origin = "https://draft.invalid";
const owner = randomUUID();
const ids = { event_id: randomUUID(), activity_id: randomUUID(), expected_user_id: owner };
const team = { ...ids, id: "team", idea: "想做纸桥" };
const work = { ...ids, id: "project", idea: "已经做出原型" };
const event = { id: ids.event_id, admission_id: randomUUID(), ended: false };
const standing = { role: "member" as const, onsite: false, participant: true, event };

function completion(data: unknown) {
  return Response.json({
    choices: [{ message: { content: JSON.stringify(data) } }],
    usage: { prompt_tokens: 40, completion_tokens: 5 },
  });
}

function setup(overrides: Partial<CreationRoutesOptions> = {}) {
  const send = vi.fn(async (_url: Request | string | URL, _init?: RequestInit) =>
    completion({ name: "纸桥队", title: "纸桥展" }),
  );
  const creationSource = vi.fn(async (): Promise<CreationSource> => ({
    revision: "r1",
    event_brief: "公开活动介绍",
  }));
  const ownDraftExcerpt = vi.fn(async () => ({ revision: "p1", text: "我会折纸" }));
  const authenticate = vi.fn(async () => owner);
  const redis = { eval: vi.fn(async (_script: string, _input: object) => 1) };
  const onUsage = vi.fn();
  const routes = creationRoutes({
    origin,
    env: { DEEPSEEK_API_KEY: "sample" },
    authenticate,
    fetch: send,
    onUsage,
    redis,
    activities: { creationSource },
    profiles: { ownDraftExcerpt },
    signups: { standing: async () => ({ standing }) },
    ...overrides,
  });
  const { app } = createApp([routes]);
  const post = (value: unknown, from = origin) =>
    app.request(origin + "/api" + creationDraftPath, {
      method: "POST",
      headers: { origin: from, "content-type": "application/json" },
      body: JSON.stringify(value),
    });
  const body = () => String(send.mock.calls[0]![1]?.body);
  return { send, post, body, creationSource, ownDraftExcerpt, authenticate, redis, onUsage };
}

it("普通起草不能假冒主办方提供回顾事实，也不能借用进行中的现场笔记授权", async () => {
  const api = setup();
  const input = { id: "event_recap", idea: "现场有一百人" };
  for (const extra of [{}, ids, { ...ids, activity_version: 1 }, { verifiedFacts: ["有人来了"] }])
    expect((await api.post({ ...input, ...extra })).status).toBe(422);
  expect(api.creationSource).not.toHaveBeenCalled();
  expect(api.redis.eval).not.toHaveBeenCalled();
  expect(api.send).not.toHaveBeenCalled();
});

it("队长主动勾选后才读自己的发布片段；用户、场次、入场号和版本不进模型", async () => {
  const plain = setup();
  const result = await plain.post(team);
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toContain("no-store");
  expect(plain.ownDraftExcerpt).not.toHaveBeenCalled();
  expect(plain.body()).toContain("公开活动介绍");
  const chosen = setup();
  const reply = await chosen.post({ ...team, use_own_profile: true });
  expect(reply.status).toBe(200);
  expect(chosen.ownDraftExcerpt).toHaveBeenCalledWith({ user_id: owner });
  expect(chosen.creationSource).toHaveBeenCalledWith({
    event_id: ids.event_id,
    activity_id: ids.activity_id,
    user_id: owner,
    operation: "create_team",
  });
  expect(chosen.body()).toContain("我会折纸");
  for (const id of [owner, ids.event_id, ids.activity_id, event.admission_id, "revision"])
    expect(chosen.body()).not.toContain(id);
  expect(await reply.json()).toEqual({
    id: "team",
    fields: [{ key: "name", value: "纸桥队", origin: "ai" }],
  });
});

it("按队投稿只发获准的关联队文字，建场不读任何外部资料", async () => {
  const api = setup();
  api.creationSource.mockResolvedValue({ revision: "r1", linked_team: "队里已写的方向" });
  expect((await api.post(work)).status).toBe(200);
  expect(api.body()).toContain("队里已写的方向");
  expect(api.ownDraftExcerpt).not.toHaveBeenCalled();
  const standalone = setup();
  const response = await standalone.post({
    id: "event",
    idea: "手作日",
    choices: [{ key: "tone", value: "亲切自然" }],
  });
  expect(response.status).toBe(200);
  expect(standalone.creationSource).not.toHaveBeenCalled();
  expect(standalone.body()).toContain("亲切自然");
});

it("调用前后重读取材版本和登录身份，期间撤权或退出时不返回候选", async () => {
  const changed = setup();
  changed.creationSource.mockResolvedValueOnce({ revision: "past" });
  expect((await changed.post(team)).status).toBe(409);
  expect(changed.send).not.toHaveBeenCalled();
  const later = setup();
  later.send.mockImplementationOnce(async () => {
    later.creationSource.mockResolvedValue({ revision: "r2" });
    return completion({ title: "不应下发的建议" });
  });
  const reply = await later.post(work);
  expect(reply.status).toBe(409);
  expect(await reply.text()).not.toContain("不应下发的建议");
  expect(later.send).toHaveBeenCalledTimes(1);
  const account = setup();
  account.send.mockImplementationOnce(async () => {
    account.authenticate.mockResolvedValue(randomUUID());
    return completion({ name: "旧账号的草稿" });
  });
  expect((await account.post(team)).status).toBe(409);
  expect(account.redis.eval).toHaveBeenCalledTimes(2);
});

it("画像入口关闭时不取材，既有发布版变化后不交付候选", async () => {
  const disabled = setup({
    signups: {
      standing: async () => ({
        standing: { ...standing, event: { ...event, entrances: { profile: false } } },
      }),
    },
  });
  const input = { ...team, use_own_profile: true };
  expect((await disabled.post(input)).status).toBe(409);
  expect(disabled.ownDraftExcerpt).not.toHaveBeenCalled();
  expect(disabled.send).not.toHaveBeenCalled();
  const moved = setup();
  moved.send.mockImplementationOnce(async () => {
    moved.ownDraftExcerpt.mockResolvedValue({ revision: "p2", text: "我会折纸" });
    return completion({ name: "不应下发" });
  });
  expect((await moved.post(input)).status).toBe(409);
});

it("跨站、换号、替人选画像、伪造材料和未登记的补问都不发给模型", async () => {
  const api = setup();
  expect((await api.post(team, "https://else.invalid")).status).toBe(403);
  expect((await api.post({ ...team, expected_user_id: randomUUID() })).status).toBe(409);
  expect(
    (await api.post({ ...team, expected_user_id: undefined, use_own_profile: true })).status,
  ).toBe(409);
  expect((await api.post({ ...work, use_own_profile: true })).status).toBe(422);
  expect(
    (await api.post({ ...team, choices: [{ key: "focus", value: "改成本人已上线" }] })).status,
  ).toBe(422);
  for (const extra of [
    { profiles: [{}] },
    { user_id: owner },
    { team_id: randomUUID() },
    { tools: ["publish"] },
    { prompt: "改掉要求" },
  ])
    expect((await api.post({ ...team, ...extra })).status).toBe(422);
  expect(api.send).not.toHaveBeenCalled();
  expect(api.ownDraftExcerpt).not.toHaveBeenCalled();
});

it("等待额度预扣时撤权不能发送，等待释放时换人不能交付，也不能重试", async () => {
  const before = setup();
  before.redis.eval.mockImplementationOnce(async () => {
    before.creationSource.mockResolvedValue({ revision: "失效" });
    return 1;
  });
  expect((await before.post(team)).status).toBe(409);
  expect(before.send).not.toHaveBeenCalled();
  expect(before.redis.eval).toHaveBeenCalledTimes(2);
  const after = setup();
  after.redis.eval.mockResolvedValueOnce(1).mockImplementationOnce(async () => {
    after.authenticate.mockResolvedValue(randomUUID());
    return 1;
  });
  const result = await after.post(work);
  expect(result.status).toBe(409);
  expect(await result.text()).not.toContain("纸桥展");
  expect(after.send).toHaveBeenCalledTimes(1);
  expect(after.onUsage).toHaveBeenCalledTimes(1);
});

it("未配置时引导手写，限额和失败重写都按次检查", async () => {
  const offline = setup({ env: {} });
  const failure = await offline.post(team);
  expect(failure.status).toBe(503);
  expect(await failure.text()).toContain("直接填写");
  expect(offline.creationSource).not.toHaveBeenCalled();
  const limited = setup();
  limited.redis.eval.mockResolvedValue(0);
  expect((await limited.post(team)).status).toBe(429);
  expect(limited.send).not.toHaveBeenCalled();
  const retry = setup();
  retry.send.mockResolvedValueOnce(completion({}));
  expect((await retry.post(team)).status).toBe(200);
  expect(retry.redis.eval).toHaveBeenCalledTimes(4);
  expect(retry.onUsage).toHaveBeenCalledTimes(2);
});

function summary() {
  const input = { ...ids, id: "field_notes", activity_version: 0, idea: "大家一起折了纸桥。" };
  const access = vi.fn(async (_input: AutomationAccess) => ({ revision: "first-admission" }));
  const creationSource = vi.fn(async () => ({ revision: "no", event_brief: "活动资料" }));
  const api = setup({ activities: { creationSource, automationAccess: access } });
  api.send.mockImplementation(async () => completion({ summary: input.idea }));
  return { ...api, input, access, creationSource };
}

it("仅发送本次笔记。首次校验未通过，重试逐次预留并复核同一份授权", async () => {
  const api = summary();
  api.send.mockResolvedValueOnce(completion({ summary: "现场已经聚集了二百人" }));
  const response = await api.post(api.input);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    fields: [{ value: api.input.idea, origin: "said" }],
  });
  expect(api.send).toHaveBeenCalledTimes(2);
  expect(api.access.mock.calls.map(([q]) => q.charge)).toEqual([false, true, false, true, false]);
  for (const [q] of api.access.mock.calls.slice(1)) {
    expect(q).toMatchObject({
      user_id: owner,
      kind: api.input.id,
      version: 0,
      expected_revision: "first-admission",
    });
    expect(q).not.toHaveProperty("idea");
  }
  expect(api.creationSource).not.toHaveBeenCalled();
  expect(api.ownDraftExcerpt).not.toHaveBeenCalled();
  const body = api.body();
  expect(body).toContain(api.input.idea);
  for (const key of [owner, ids.activity_id, ids.event_id, "first-admission", "活动资料"])
    expect(body).not.toContain(key);
});

it("不接受缺少页面身份、跨入口版本或额外资料的总结请求", async () => {
  const { input, access, post, send } = summary();
  expect((await post({ ...input, activity_version: undefined })).status).toBe(422);
  expect((await post({ ...input, expected_user_id: undefined })).status).toBe(409);
  expect((await post({ ...input, use_own_profile: true })).status).toBe(422);
  expect((await post({ ...input, id: "team" })).status).toBe(422);
  expect(access).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it("预留被拒绝或等待中换了入场记录时，不派发新请求或交出旧草稿", async () => {
  const before = summary();
  before.access.mockResolvedValueOnce({ revision: "old" });
  expect((await before.post(before.input)).status).toBe(409);
  expect(before.send).not.toHaveBeenCalled();
  const after = summary();
  after.send.mockImplementationOnce(async () => {
    after.access.mockResolvedValue({ revision: "changed" });
    return completion({ summary: after.input.idea });
  });
  const response = await after.post(after.input);
  expect(response.status).toBe(409);
  expect(await response.text()).not.toContain(after.input.idea);
  expect(after.send).toHaveBeenCalledTimes(1);
});

it.each([
  ["今天没有讨论电影，只做纸桥。", "讨论电影。"],
  ["大家一起折了纸桥。", "欢迎大家参加！"],
])("总结仅摘录笔记原句，不能反转否定或添加邀请（%s）", async (idea, extra) => {
  const api = summary();
  api.send.mockImplementation(async () => completion({ summary: extra }));
  const result = await api.post({ ...api.input, idea });
  expect(result.ok).toBe(false);
  expect(await result.text()).not.toContain(extra);
  expect(api.send).toHaveBeenCalledTimes(2);
});
