import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openOrganizerUpdates } from "@jiaoji/api-client";
import { changesAfter, frames, initialVersion, watchOrganizer } from "../src/manage/updates";

vi.mock("@jiaoji/api-client", () => ({ openOrganizerUpdates: vi.fn() }));
const open = vi.mocked(openOrganizerUpdates);
const id = "e859d3b8-e076-4d7b-92c7-68afbc38b372";
const block = { scope: "activity", activity_id: id } as const;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal("window", new EventTarget());
});
afterEach(() => {
  open.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function feed() {
  let output: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      output = controller;
    },
  });
  const send = (text: string) => output.enqueue(new TextEncoder().encode(text + "\n\n"));
  const response = new Response(body, {
    headers: { "content-type": "text/event-stream; charset=utf-8" },
  });
  open.mockImplementationOnce(async (_id, signal) => {
    signal.addEventListener("abort", () => output.error(new Error("cancelled")), { once: true });
    return response;
  });
  return { send, close: () => output.close() };
}

function dashboard() {
  const refresh = vi.fn();
  const status = vi.fn();
  const stop = watchOrganizer(id, { refresh, status });
  return { refresh, status, stop };
}

it("分片与不同换行都只还原范围消息，多带用户或动作内容的消息被拒绝", () => {
  const receive = vi.fn();
  const read = frames(receive);
  read(": ready\r");
  read("\n\r\ndata: " + JSON.stringify(block).slice(0, 12));
  read(JSON.stringify(block).slice(12) + "\n\n: heartbeat\n\n");
  expect(receive.mock.calls).toEqual([["ready"], [block], ["heartbeat"]]);
  expect(() => read('data: {"scope":"enrollment","user_id":"private"}\n\n')).toThrow();
  expect(() => read('data: {"scope":"activity"}\n\n')).toThrow();
  expect(receive).toHaveBeenCalledTimes(3);
});

it("只递增受影响的范围，重新连接时补读所有授权视图", () => {
  const changed = changesAfter(initialVersion, [block, block, { scope: "enrollment" }]);
  expect(changed).toEqual({ ...initialVersion, activity: 1, enrollment: 1 });
  expect(changesAfter(changed, null)).toEqual({
    activity: 2,
    enrollment: 2,
    event: 1,
    notification: 1,
    assistant: 1,
  });
});

it("收到举报提醒时只刷新首页提示，重复消息合并，未附带举报内容", async () => {
  const { send } = feed();
  const { stop, refresh } = dashboard();
  send(": ready");
  send('data: {"scope":"notification"}');
  send('data: {"scope":"notification"}');
  await vi.advanceTimersByTimeAsync(300);
  const latest = refresh.mock.calls.at(-1)?.[0];
  expect(latest).toEqual([{ scope: "notification" }]);
  expect(changesAfter(initialVersion, latest)).toEqual({ ...initialVersion, notification: 1 });
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(open).toHaveBeenCalledTimes(1);
  stop();
});

it("一场只开一条连接，合并同一波重复通知，心跳不重读，离开页面立即取消", async () => {
  const { send } = feed();
  const { stop, refresh, status } = dashboard();
  send(": ready");
  send("data: " + JSON.stringify(block));
  send("data: " + JSON.stringify(block));
  send('data: {"scope":"event"}');
  send(": heartbeat");
  await vi.advanceTimersByTimeAsync(400);
  expect(status).toHaveBeenLastCalledWith("live");
  expect(open).toHaveBeenCalledTimes(1);
  expect(refresh.mock.calls).toEqual([[null], [[block, { scope: "event" }]]]);
  send("data: " + JSON.stringify(block));
  await vi.advanceTimersByTimeAsync(1);
  stop();
  expect(open.mock.calls[0]![1].aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(20000);
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(open).toHaveBeenCalledTimes(1);
});

it("断线揭示降级，定时补读不堆叠，自动重连成功后取消定时器", async () => {
  const first = feed();
  open.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
  const next = feed();
  const { stop, refresh, status } = dashboard();
  first.send(": ready");
  first.close();
  await vi.advanceTimersByTimeAsync(5100);
  expect(status).toHaveBeenLastCalledWith("degraded");
  expect(refresh).toHaveBeenCalledTimes(3);
  next.send(": ready");
  await vi.advanceTimersByTimeAsync(2000);
  expect(status).toHaveBeenLastCalledWith("live");
  expect(refresh).toHaveBeenCalledTimes(4);
  await vi.advanceTimersByTimeAsync(10000);
  expect(refresh).toHaveBeenCalledTimes(4);
  stop();
});

it("没有心跳时取消卡住的连接，重新回到页面立即核权补读", async () => {
  const first = feed();
  const second = feed();
  const { stop, status } = dashboard();
  first.send(": ready");
  await vi.advanceTimersByTimeAsync(18200);
  expect(open.mock.calls[0]![1].aborted).toBe(true);
  expect(status).toHaveBeenLastCalledWith("degraded");
  Object.assign(document, { hidden: true });
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(30000);
  expect(open).toHaveBeenCalledTimes(1);
  Object.assign(document, { hidden: false });
  document.dispatchEvent(new Event("visibilitychange"));
  second.send(": ready");
  await vi.advanceTimersByTimeAsync(100);
  expect(status).toHaveBeenLastCalledWith("live");
  expect(open).toHaveBeenCalledTimes(2);
  stop();
});
