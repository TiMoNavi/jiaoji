import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ApplicationTopics } from "@jiaoji/schema";
import {
  applicationReference,
  availableTopics,
  useDraft,
  type DraftProps,
} from "../src/opening-message.topics";

// 这里仅模拟挂载及再次渲染。读取、取消、选择和起草仍走申请窗实际使用的代码和接口包。
const react = vi.hoisted(() => ({
  effects: [] as Array<() => void | (() => void)>,
  slots: [] as unknown[],
  index: 0,
}));
vi.mock("react", async (load) => ({
  ...(await load<Record<string, unknown>>()),
  useEffect: (effect: () => void) => react.effects.push(effect),
  useEffectEvent: (fn: unknown) => fn,
  useRef(initial: unknown) {
    const index = react.index++;
    return (react.slots[index] ??= { current: initial });
  },
  useState(initial: unknown) {
    const index = react.index++;
    if (!(index in react.slots))
      react.slots[index] = typeof initial === "function" ? initial() : initial;
    return [
      react.slots[index],
      (value: unknown) => {
        react.slots[index] = value;
      },
    ];
  },
}));

const source = {
  eventId: "b2374f83-36d9-45ab-a3bf-fef786351253",
  targetId: "440623f5-16de-45f6-bdef-6691ee86932c",
  origin: "profile" as const,
};
const reference = { event_id: source.eventId, target_id: source.targetId, origin: "profile" };
const recommendationId = "5f29c230-3375-42d4-a843-7b97699e1095";
const mine = "我给剧场录过现场声";
const theirs = "我会修复老唱片";
const need = "想找人修复老唱片";
const other = "我想找人录现场声";
const revision = "current";
const options: ApplicationTopics = {
  automatic: "mine",
  revision,
  items: [
    { kind: "mine", label: "我想找人修复老唱片", mine: need, theirs },
    { kind: "theirs", label: "TA 想找人录现场声", mine, theirs: other },
    { kind: "hello", label: "只是想认识一下", mine, theirs },
  ],
};
const draft = { message: "我给剧场录过现场声，看到你会修复老唱片，想请教怎么修复。", mine, theirs };
const requests = vi.fn<typeof fetch>();
const tick = () => vi.advanceTimersByTimeAsync(30);
function generated() {
  return requests
    .mockResolvedValueOnce(Response.json(options))
    .mockResolvedValueOnce(Response.json({ ...draft, need }));
}
function body(index: number) {
  return JSON.parse(String(requests.mock.calls[index][1]?.body));
}

function mount(props: Partial<DraftProps> = {}) {
  react.slots.length = 0;
  function render() {
    react.index = 0;
    react.effects.length = 0;
    return useDraft({ source, busy: false, ...props });
  }
  const first = render();
  const cleanups = react.effects.map((fn) => fn());
  const stop = () => cleanups.forEach((cleanup) => cleanup?.());
  return { render, first, stop };
}

function delayed() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  requests.mockReturnValueOnce(promise);
  return (value: unknown) => resolve(Response.json(value));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal("fetch", requests);
});
afterEach(() => {
  requests.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([true, false])("第一次匹配 %s，重挂不重复起草，主动重开可以起草", async (matched) => {
  const draft = { edit: vi.fn() };
  if (matched) generated();
  else requests.mockResolvedValueOnce(Response.json({ ...options, automatic: null }));
  const first = mount({ draft });
  await tick();
  first.stop();
  requests.mockResolvedValueOnce(Response.json(options));
  const back = mount({ draft });
  await tick();
  expect(requests).toHaveBeenCalledTimes(matched ? 3 : 2);
  expect(back.render()).toMatchObject({ value: "", status: "choose" });
  expect(draft.edit).not.toHaveBeenCalled();
  back.stop();
  generated();
  const reopened = mount({ draft: { edit: vi.fn() } });
  await tick();
  expect(reopened.render().status).toMatchObject({ need });
  reopened.stop();
});

it("主页只交本人选中的话题与版本，有匹配时自动选我的需要，换说法沿用版本", async () => {
  generated().mockResolvedValueOnce(Response.json({ ...draft, need }));
  const { render, stop } = mount();
  await tick();
  expect(requests.mock.calls.map(([path]) => path)).toEqual([
    "/api/conversations/drafts/application/topics",
    "/api/conversations/drafts/application",
  ]);
  expect(body(0)).toEqual(reference);
  expect(body(1)).toEqual({ ...reference, topic: "mine", revision, variant: 0 });
  expect(render()).toMatchObject({ selected: "mine", value: draft.message, status: { need } });
  render().suggest();
  await tick();
  expect(body(2)).toEqual({ ...reference, topic: "mine", revision, variant: 1 });
  stop();
});

it("只有对方的需要、没填或没对上都不自动起草，点了才用对方的话题", async () => {
  requests
    .mockResolvedValueOnce(
      Response.json({ ...options, automatic: null, items: options.items.slice(1) }),
    )
    .mockResolvedValueOnce(Response.json({ ...draft, need: other }));
  const { render, stop } = mount();
  await tick();
  expect(requests).toHaveBeenCalledOnce();
  expect(render()).toMatchObject({ status: "choose", value: "", selected: undefined });
  render().pick(render().topics!.items[0]);
  await tick();
  expect(body(1)).toEqual({ ...reference, topic: "theirs", variant: 0, revision });
  expect(render().status).toMatchObject({ mine, theirs, need: other });
  stop();
});

it("换话题后旧回复比新回复晚到，只保留最新话题和授权依据", async () => {
  requests.mockResolvedValueOnce(Response.json(options));
  const finish = delayed();
  requests.mockResolvedValueOnce(Response.json(draft));
  const { render, stop } = mount();
  await tick();
  render().pick(render().topics!.items[2]);
  await tick();
  expect(body(2)).toEqual({ ...reference, topic: "hello", revision, variant: 0 });
  finish({ ...draft, message: "不显示旧文", need });
  await tick();
  expect(render()).toMatchObject({ selected: "hello", status: draft, value: draft.message });
  stop();
});

it.each(["", "我想聊修复"])("手写过就不自动起草，自己清空的也保留 %s", async (value) => {
  const finish = delayed();
  const { first, render, stop } = mount();
  await tick();
  first.edit(value);
  finish(options);
  await tick();
  expect(requests).toHaveBeenCalledOnce();
  expect(render()).toMatchObject({ status: "edited", value });
  stop();
});

it.each(["手写", "切到后台", "换账号", "另一个标签退出", "关闭", "卸载"])(
  "%s 后晚来的起草结果不再写入上层编辑框",
  async (action) => {
    requests.mockResolvedValueOnce(Response.json(options));
    const finish = delayed();
    const edit = vi.fn();
    const { render, stop } = mount({ draft: { edit } });
    await tick();
    expect(render().status).toBe("loading");
    if (action === "手写") render().edit("保留手写");
    if (action === "关闭") render().cancel();
    if (action === "卸载") stop();
    if (action === "切到后台") window.dispatchEvent(new Event("pagehide"));
    if (action === "换账号") window.dispatchEvent(new Event("jiaoji-account"));
    if (action === "另一个标签退出")
      window.dispatchEvent(Object.assign(new Event("storage"), { key: "jiaoji-account-logout" }));
    expect(requests.mock.calls[1][1]?.signal?.aborted).toBe(true);
    finish({ ...draft, need });
    await tick();
    expect(edit.mock.calls).toEqual(action === "手写" ? [["保留手写"]] : []);
    if (action === "换账号" || action === "另一个标签退出") expect(render().expired).toBe(true);
    stop();
  },
);

it("离开后先清除旧依据，回来话题版本有变化就不恢复也不自动重写", async () => {
  generated().mockResolvedValueOnce(Response.json({ ...options, revision: "changed" }));
  const { render, stop } = mount();
  await tick();
  expect(render().value).toEqual(draft.message);
  window.dispatchEvent(new Event("pagehide"));
  expect(render()).toMatchObject({ topics: undefined, value: "", status: "checking" });
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  await tick();
  expect(render()).toMatchObject({ status: "changed", value: "" });
  expect(requests).toHaveBeenCalledTimes(3);
  stop();
});

it("切换账号时连旧话题也收回，即使读话题还没有返回", async () => {
  const finish = delayed();
  const { render, stop } = mount();
  await tick();
  window.dispatchEvent(new Event("jiaoji-account"));
  finish(options);
  await tick();
  expect(requests).toHaveBeenCalledOnce();
  expect(render()).toMatchObject({ topics: undefined, expired: true, value: "" });
  stop();
});

it("前台定期核对，重新获得焦点也会复核。同一版不再写，不同版撤下旧稿", async () => {
  generated()
    .mockResolvedValueOnce(Response.json(options))
    .mockResolvedValueOnce(Response.json({ ...options, revision: "later" }));
  const { render, stop } = mount();
  await tick();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(render().value).toBe(draft.message);
  window.dispatchEvent(new Event("focus"));
  await tick();
  expect(render()).toMatchObject({ value: "", selected: undefined, status: "changed" });
  expect(requests.mock.calls.map(([url]) => String(url).split("/").pop())).toEqual([
    "topics",
    "application",
    "topics",
    "topics",
  ]);
  stop();
});

it("发出自动稿前重读当前版，版次变化不能发，自己编辑后再发送不依赖模型", async () => {
  generated()
    .mockResolvedValueOnce(Response.json({ ...options, revision: "later" }))
    .mockResolvedValueOnce(Response.json({ ...options, revision: "latest" }));
  const { render, stop } = mount();
  await tick();
  const previous = render();
  expect(await previous.verify()).toBe(false);
  expect(await previous.verify()).toBe(false);
  expect(render()).toMatchObject({ value: "", status: "changed" });
  render().edit("我的理由保留");
  expect(await previous.verify()).toBe(false);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(render()).toMatchObject({ value: "我的理由保留", status: "changed" });
  expect(await render().verify()).toBe(true);
  expect(requests).toHaveBeenCalledTimes(4);
  stop();
});

it("复核版次未变可继续，第二次复核途中改字就不能再发旧稿", async () => {
  generated().mockResolvedValueOnce(Response.json(options));
  const edit = vi.fn();
  const { render, stop } = mount({ draft: { edit } });
  await tick();
  expect(render().value).toBe(draft.message);
  expect(await render().verify()).toBe(true);
  expect(edit).not.toHaveBeenCalled();
  const finish = delayed();
  const pending = render().verify();
  render().edit("新内容");
  finish(options);
  expect(await pending).toBe(false);
  expect(edit.mock.calls).toEqual([["新内容"]]);
  stop();
});

it.each(["初次没匹配", "初次读取失败"])(
  "%s 后复核才匹配，恢复页面也不能自动起草",
  async (caseName) => {
    const initial =
      caseName === "初次没匹配"
        ? Response.json({ ...options, automatic: null, items: options.items.slice(1) })
        : Response.json({}, { status: 503 });
    const latest = { ...options, revision: "fresh" };
    requests
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce(Response.json(latest))
      .mockResolvedValueOnce(Response.json(latest));
    const { render, stop } = mount();
    await tick();
    window.dispatchEvent(new Event("focus"));
    await tick();
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    await tick();
    expect(render()).toMatchObject({ selected: undefined, status: "choose", value: "" });
    expect(requests.mock.calls.every(([path]) => String(path).endsWith("/topics"))).toBe(true);
    stop();
  },
);

it("发送核对期间离开，即使返回同版也不能继续发送", async () => {
  generated();
  const finish = delayed();
  const { render, stop } = mount();
  await tick();
  const pending = render().verify();
  window.dispatchEvent(new Event("pagehide"));
  expect(await pending).toBe(false);
  finish(options);
  await tick();
  expect(render().value).toBe("");
  stop();
});

it("缺少推荐号不能推定来自主页，也不能混传。补一句不读话题、不起草", async () => {
  expect(applicationReference({ ...source, origin: undefined })).toBeUndefined();
  expect(applicationReference({ ...source, recommendationId })).toBeUndefined();
  const { render, stop } = mount({ supplement: true });
  await tick();
  expect(render().enabled).toBe(false);
  expect(requests).not.toHaveBeenCalled();
  stop();
});

it.each([
  { ...options, items: [...options.items, options.items[0]] },
  { ...options, automatic: "theirs" },
  { ...options, items: [{ kind: "hello", label: "认识一下" }] },
  { ...options, items: [{ ...options.items[2], theirs: "发到 test@example.invalid" }] },
])("多余、不完整和含联系信息的话题一律不用 %#", async (result) => {
  requests.mockResolvedValueOnce(Response.json(result));
  await expect(availableTopics(source, new AbortController().signal)).rejects.toBeDefined();
  expect(requests).toHaveBeenCalledOnce();
});

it("起草失败或依据和所选话题不符均不回填，自己写的仍能保留", async () => {
  requests
    .mockResolvedValueOnce(Response.json(options))
    .mockResolvedValueOnce(Response.json({ ...draft, need: other }))
    .mockResolvedValueOnce(Response.json({}, { status: 503 }));
  const { render, stop } = mount();
  await tick();
  expect(render()).toMatchObject({ status: "failed", value: "" });
  render().edit("保留手写");
  render().suggest();
  await tick();
  expect(render()).toMatchObject({ status: "failed", value: "保留手写" });
  stop();
});

it("授权变化后收回话题，重新输入也不恢复旧选项", async () => {
  requests
    .mockResolvedValueOnce(Response.json(options))
    .mockResolvedValueOnce(Response.json({ error: { code: "conflict" } }, { status: 409 }));
  const { render, stop } = mount();
  await tick();
  expect(render()).toMatchObject({
    status: "unavailable",
    topics: undefined,
    value: "",
    selected: undefined,
  });
  render().edit("我自己写");
  expect(render()).toMatchObject({ topics: undefined, value: "我自己写" });
  stop();
});

it("先手写再选题，撤下自动稿后恢复的手写内容仍可以发", async () => {
  requests
    .mockResolvedValueOnce(Response.json({ ...options, automatic: null }))
    .mockResolvedValueOnce(Response.json(draft))
    .mockResolvedValueOnce(Response.json({ ...options, revision: "new" }));
  const { render, stop } = mount();
  await tick();
  render().edit("我自己写的");
  render().pick(render().topics!.items[2]);
  await tick();
  expect(render().value).toBe(draft.message);
  expect(await render().verify()).toBe(false);
  expect(render().value).toBe("我自己写的");
  expect(await render().verify()).toBe(true);
  stop();
});
