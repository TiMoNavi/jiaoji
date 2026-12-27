import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAgentThread, type Entry } from "../lib/agent";

type State = { conversationId: string; entries: Entry[]; round: number };
const state = vi.hoisted(() => ({
  current: { conversationId: "fixed", entries: [], round: 0 } as State,
  busy: false,
}));

// 只隔离渲染和本地历史；调用线上同一个 send，直接检查请求与每次状态更新。
vi.mock("react", () => ({
  useState(initial: State | boolean) {
    if (typeof initial === "boolean")
      return [
        state.busy,
        (value: boolean) => {
          state.busy = value;
        },
      ];
    return [
      state.current,
      (update: (previous: State) => State) => {
        state.current = update(state.current);
      },
    ];
  },
  useCallback: <T>(callback: T) => callback,
  useEffect: () => {},
  useRef: <T>(current: T) => ({ current }),
}));
vi.mock("@jiaoji/feature-discovery/directive-view", () => ({ isPeopleDirective: () => false }));
vi.mock("@jiaoji/feature-profile/directives", () => ({ isProfileDirective: () => false }));
beforeEach(() => {
  state.current = { conversationId: "fixed", entries: [], round: 0 };
  state.busy = false;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function responseByByte(text: string) {
  const bytes = new TextEncoder().encode(text);
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    }),
  );
}
function delta(text: string) {
  return `event: message.delta\ndata: ${JSON.stringify({ message_id: "m", delta: text })}\n\n`;
}

it("对话保留模块和去空白后的问题，中文被逐字节切开时也拼回同一条消息", async () => {
  const body = delta("你") + "event: broken\ndata: !\n\n" + delta("好！") + delta("半句").trimEnd();
  const request = vi.fn().mockResolvedValue(responseByByte(body));
  vi.stubGlobal("fetch", request);
  await useAgentThread("event", "self").send("  时间  ");
  expect(request).toHaveBeenCalledWith("/api/conversations/fixed/turns", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "时间", module: "event" }),
  });
  expect(state.current.entries).toMatchObject([
    { kind: "me", text: "时间" },
    { kind: "ai", text: "你好！" },
  ]);
  expect(state.busy).toBe(false);
});

it("流中止后不自动重发，恢复输入，保留手动重试的轮次", async () => {
  const aborted = new Response(
    new ReadableStream({
      start(c) {
        c.error(new DOMException("cancel", "AbortError"));
      },
    }),
  );
  const request = vi
    .fn()
    .mockResolvedValueOnce(aborted)
    .mockResolvedValueOnce(responseByByte(delta("可以")));
  vi.stubGlobal("fetch", request);
  await useAgentThread("event", "self").send("找搭档");
  expect(state.current.entries.at(-1)).toMatchObject({
    kind: "error",
    text: "网络断了，稍后再发一次",
  });
  expect(state.busy).toBe(false);
  expect(request).toHaveBeenCalledTimes(1);
  await useAgentThread("event", "self").send("找搭档");
  expect(state.current.round).toBe(2);
  expect(state.current.entries.at(-1)).toMatchObject({ kind: "ai", text: "可以" });
});

it("身份过期触发回调，静默开场不产生用户消息", async () => {
  const onUnauthorized = vi.fn();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
  await useAgentThread("profile", "self", { onUnauthorized }).send("开始", { silent: true });
  expect(onUnauthorized).toHaveBeenCalledTimes(1);
  expect(state.current.entries).toMatchObject([
    { kind: "error", text: expect.stringContaining("登录") },
  ]);
});

it("显式选场的访谈每一轮都传活动，通用访谈和办活动没有活动参数", async () => {
  const eventId = "b87934bf-dca0-4386-bebb-0158f3e39eda";
  const request = vi.fn(async (_path: string, _init: RequestInit) => responseByByte(delta("继续")));
  vi.stubGlobal("fetch", request);
  await useAgentThread("profile", "self", { eventId }).send("开场", { silent: true });
  await useAgentThread("profile", "self", { eventId }).send("我画地图");
  await useAgentThread("profile", "self").send("通用");
  await useAgentThread("event", "self", { eventId }).send("新建");
  expect(request.mock.calls.map(([, init]) => JSON.parse(String(init.body)))).toEqual([
    { text: "开场", module: "profile", event_id: eventId },
    { text: "我画地图", module: "profile", event_id: eventId },
    { text: "通用", module: "profile" },
    { text: "新建", module: "event" },
  ]);
  expect(request.mock.calls[0]?.[1].signal).toBeInstanceOf(AbortSignal);
});
