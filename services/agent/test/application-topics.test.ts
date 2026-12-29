import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import {
  applicationDraftPath,
  applicationTopicsPath,
  type ApplicationTopics,
} from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { draftRoutes } from "../src/drafts";

const origin = "https://test.invalid";
const reference = { event_id: randomUUID(), target_id: randomUUID(), origin: "profile" };
const self = randomUUID();
const mine = "我在做导路手环，进楼后位置总是偏到隔壁";
const theirs = "我能帮忙排查定位漂移";
const need = "想找人排查定位漂移";
const shell = "我给导路手环打样过三版外壳";
const request = "我想找人一起做手环外壳";
const text = "我在做导路手环，看到你能排查定位漂移，能帮我看看手环进楼后的位置吗？";
const revision = "verified-1";
const options: ApplicationTopics = {
  revision,
  automatic: "mine",
  items: [
    { kind: "mine", mine: need, theirs, label: "我想找人排查定位漂移" },
    { kind: "theirs", mine: shell, theirs: request, label: "TA 想找人一起做手环外壳" },
    { kind: "hello", mine, theirs, label: "只是想认识一下" },
  ],
};

function complete(message: string) {
  return Response.json({
    choices: [{ message: { content: message }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 2 },
  });
}

function setup(topics?: ApplicationTopics, enabled = true) {
  const source = { revision, mine: [mine, shell], theirs: [theirs], topics };
  const read = vi.fn(async () => source);
  const authenticate = vi.fn(async () => self);
  const send = vi.fn<typeof fetch>(async () => complete(JSON.stringify({ message: text })));
  const redis = { eval: vi.fn(async () => 1) };
  const onUsage = vi.fn();
  const routes = draftRoutes({
    authenticate,
    matches: { applicationFacts: read },
    redis,
    onUsage,
    fetch: send,
    env: { AUTH_PUBLIC_ORIGIN: origin, DEEPSEEK_API_KEY: enabled ? "unit-test" : "" },
  });
  const { app } = createApp([routes]);
  const post = (path: string, source: object) =>
    app.request(origin + "/api" + path, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(source),
    });
  const list = () => post(applicationTopicsPath, reference);
  const draft = (selection: object = { topic: "mine", revision }) =>
    post(applicationDraftPath, { ...reference, ...selection });
  const prompt = (index: number) =>
    JSON.parse(JSON.parse(String(send.mock.calls[index]![1]!.body)).messages[1].content);
  return { post, list, draft, source, read, authenticate, redis, send, onUsage, prompt };
}

it("主页取话题只读当前双方授权，即使没开模型，也不计次、不起草、不返回整份资料", async () => {
  const api = setup(options, false);
  const response = await api.list();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(options);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(api.read).toHaveBeenCalledWith({ ...reference, user_id: self });
  expect(api.authenticate).toHaveBeenCalledTimes(2);
  expect(api.redis.eval).not.toHaveBeenCalled();
  expect(api.send).not.toHaveBeenCalled();
});

it("从主页起草必须同时有话题和版本，即便匹配本人需要", async () => {
  const api = setup(options);
  expect((await api.draft({})).ok).toBe(false);
  expect(api.send).not.toHaveBeenCalled();
  expect(api.redis.eval).not.toHaveBeenCalled();
});

it("没有匹配时，旧请求、伪造话题、过期话题、漏传版本都不能起草", async () => {
  const explicit = { ...options, automatic: null, items: options.items.slice(1) };
  const api = setup(explicit);
  for (const selection of [
    {},
    { topic: "mine", revision },
    { topic: "hello" },
    { revision },
    { topic: "hello", revision: "old" },
    { topic: "theirs", revision, need: "外部资料" },
  ]) {
    expect((await api.draft(selection)).ok).toBe(false);
  }
  expect(api.send).not.toHaveBeenCalled();
  expect(api.redis.eval).not.toHaveBeenCalled();
  expect((await setup().draft()).ok).toBe(false);
});

it("只有明确选另一个人的需要才交给模型，重读依据时仍只凭原入口", async () => {
  const api = setup({ ...options, automatic: null, items: options.items.slice(1) });
  const message = "你想找人一起做手环外壳，我给导路手环打样过三版外壳，想跟你聊聊外壳。";
  api.send.mockImplementation(async () => complete(JSON.stringify({ message })));
  const result = await api.draft({ topic: "theirs", revision });
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ message, mine: shell, theirs, need: request });
  expect(api.prompt(0)).toEqual({
    topic: "theirs",
    mine: shell,
    theirs,
    need: request,
    variant: 0,
  });
  expect(api.read.mock.calls).toEqual(Array(3).fill([{ ...reference, user_id: self }]));
});

it("只打招呼时两边的需要均不交给模型，也不向界面冒充需要", async () => {
  const api = setup(options);
  const result = await api.draft({ topic: "hello", revision });
  expect(await result.json()).toEqual({ message: text, mine, theirs });
  expect(api.prompt(0)).toEqual({ topic: "hello", mine, theirs, variant: 0 });
});

it.each(["{}", "格式不正确", JSON.stringify({ message: text + "我赚了九万。" })])(
  "核对失败 %s，重写一次，重新核权限并独立计次，不携带之前的错误正文",
  async (bad) => {
    const api = setup(options);
    api.send.mockResolvedValueOnce(complete(bad));
    const result = await api.draft();
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ message: text, mine, theirs, need });
    expect(api.prompt(1)).toEqual({ ...api.prompt(0), rewrite: true });
    expect(api.send).toHaveBeenCalledTimes(2);
    expect(api.onUsage).toHaveBeenCalledTimes(2);
    expect(api.redis.eval).toHaveBeenCalledTimes(4);
    expect(api.read).toHaveBeenCalledTimes(5);
  },
);

it("连续两次不合格就留给本人，不回传失败正文或自动第三次", async () => {
  const api = setup(options);
  api.send.mockImplementation(async () =>
    complete(JSON.stringify({ message: "我已拿到十项大奖" })),
  );
  const result = await api.draft();
  const raw = await result.text();
  expect(result.ok).toBe(false);
  expect(raw).toContain("自己写");
  expect(raw).not.toContain("大奖");
  expect(api.send).toHaveBeenCalledTimes(2);
});

it.each(["version", "identity"])("重写之前发现 %s 变化就中止，不能带旧资料重试", async (change) => {
  const api = setup(options);
  api.send.mockImplementation(async () => {
    if (change === "version") api.source.revision = "new";
    else api.authenticate.mockResolvedValue(randomUUID());
    return complete("{}");
  });
  expect((await api.draft()).status).toBe(409);
  expect(api.send).toHaveBeenCalledTimes(1);
});

it("选择前换号、话题混入联系信息或额外传事实都拒绝", async () => {
  const api = setup(options);
  api.authenticate.mockResolvedValueOnce(self).mockResolvedValue(randomUUID());
  expect((await api.list()).ok).toBe(false);
  const unsafe = structuredClone(options);
  unsafe.items[0]!.mine = "加我微信 12345678";
  const blocked = setup(unsafe);
  expect((await blocked.list()).ok).toBe(false);
  expect((await blocked.draft()).ok).toBe(false);
  const extra = { ...reference, mine: "我做过定位" };
  expect((await blocked.post(applicationTopicsPath, extra)).status).toBe(422);
  expect(blocked.send).not.toHaveBeenCalled();
});
