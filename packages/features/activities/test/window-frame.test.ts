import { it, expect, vi, afterEach } from "vitest";
import { mountWindow, signalType, windowUrl } from "../src/external/frame";

const local = { protocol: "http:", hostname: "localhost", port: "14772" };
const target = {
  kind: "test_card",
  approval: { version: 9, digest: "3".repeat(64) },
  input: { self: { nickname: "小禾" } },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("窗口使用不同的本机域名，地址不含账号、同意与其他运行时资料", () => {
  const path = "/window/test_card/9/" + "3".repeat(64);
  expect(windowUrl(local, target)).toBe("http://127.0.0.1:4873" + path);
  expect(windowUrl({ ...local, hostname: "127.0.0.1" }, target)).toBe(
    "http://localhost:4873" + path,
  );
  for (const field of [
    { protocol: "https:" },
    { hostname: "example.invalid" },
    { port: "4873" },
    { port: "" },
  ])
    expect(() => windowUrl({ ...local, ...field }, target)).toThrow();
  expect(() => windowUrl(local, { ...target, kind: "invalid/path" })).toThrow();
});

it("只接受本轮握手的无附加内容的状态信号", () => {
  const first = { type: "ready", nonce: "current", protocol: 1 };
  expect(signalType(first, "current")).toBe("ready");
  expect(signalType(first, "other")).toBe("error");
  for (const extra of [
    { protocol: 2 },
    { type: "submit" },
    { type: "withdraw" },
    { type: "notify" },
    { html: "" },
  ])
    expect(signalType({ ...first, ...extra }, "current")).toBe("error");
});

function mockFrame(read = vi.fn(async () => target.input)) {
  vi.useFakeTimers();
  const post = vi.fn();
  const port1 = { onmessage: (_e: unknown) => {}, postMessage: vi.fn(), close: vi.fn() };
  const port2 = {};
  const peer = { postMessage: post };
  const frame = {
    contentWindow: peer,
    isConnected: true,
    onload: () => {},
    sandbox: { add: vi.fn() },
    setAttribute: vi.fn(),
    remove: vi.fn(),
  };
  vi.stubGlobal("window", { location: local });
  vi.stubGlobal("document", { createElement: () => frame, hidden: false });
  vi.stubGlobal(
    "MessageChannel",
    class {
      port1 = port1;
      port2 = port2;
    },
  );
  const ready = vi.fn(),
    fail = vi.fn();
  const stop = mountWindow(
    { append: vi.fn() } as unknown as HTMLElement,
    { ...target, read },
    ready,
    fail,
  );
  frame.onload();
  const nonce = post.mock.calls[0]?.[0].nonce;
  const reply = (type: string) =>
    port1.onmessage({ data: { type, protocol: 1, nonce }, ports: [] });
  return { post, port1, port2, frame, reply, ready, fail, stop, read };
}

it("只交付一次空信道，先确认再传内容，重放会关闭窗口", async () => {
  const { post, port1, port2, frame, reply, ready, fail, read } = mockFrame();
  expect(frame.sandbox.add.mock.calls).toEqual([["allow-scripts"]]);
  expect(frame.setAttribute).toHaveBeenCalledWith("credentialless", "");
  expect(post.mock.calls[0]?.[2]).toEqual([port2]);
  expect(JSON.stringify(post.mock.calls[0]?.[0])).not.toContain("小禾");
  expect(port1.postMessage).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
  reply("ready");
  await vi.advanceTimersByTimeAsync(0);
  expect(read).toHaveBeenCalledOnce();
  expect(port1.postMessage).toHaveBeenCalledWith(
    expect.objectContaining({ type: "start", input: target.input }),
  );
  reply("rendered");
  expect(ready).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(5500);
  expect(fail).not.toHaveBeenCalled();
  reply("ready");
  expect(fail).toHaveBeenCalledOnce();
  expect(port1.close).toHaveBeenCalledOnce();
  expect(frame.remove).toHaveBeenCalledOnce();
  expect(port1.postMessage).toHaveBeenCalledOnce();
});

it("握手等待期间撤权不会拿到旧内容，核验结束前离开也不传递", async () => {
  const read = vi.fn(async () => target.input);
  const stale = mockFrame(read);
  read.mockRejectedValueOnce(new Error("权限已变化"));
  stale.reply("ready");
  await vi.advanceTimersByTimeAsync(0);
  expect(stale.fail).toHaveBeenCalledOnce();
  expect(stale.port1.postMessage).not.toHaveBeenCalled();
  const cancelled = mockFrame();
  cancelled.reply("ready");
  cancelled.stop();
  await vi.advanceTimersByTimeAsync(0);
  expect(cancelled.port1.postMessage).not.toHaveBeenCalled();
  expect(cancelled.fail).not.toHaveBeenCalled();
});

it("窗口加载超时、意外导航或次序错误只结束当前窗口", () => {
  const first = mockFrame();
  vi.advanceTimersByTime(5100);
  expect(first.fail).toHaveBeenCalledOnce();
  expect(first.port1.close).toHaveBeenCalledOnce();
  const second = mockFrame();
  second.frame.onload();
  expect(second.fail).toHaveBeenCalledOnce();
  const third = mockFrame();
  third.reply("rendered");
  expect(third.fail).toHaveBeenCalledOnce();
  expect(third.port1.postMessage).not.toHaveBeenCalled();
  const fourth = mockFrame();
  fourth.stop();
  vi.advanceTimersByTime(5100);
  expect(fourth.fail).not.toHaveBeenCalled();
});
