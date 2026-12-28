import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mailboxAccount, watchMailboxFocus } from "../src/account";

const data = { incoming: [], outgoing: [], contacts: [] };
const changed = vi.fn();
const request = vi.fn<typeof fetch>();
const list = vi.fn(async () => data);
const actions = { list, decide: vi.fn() };
const me = (id: string) => Response.json({ id });

beforeEach(() => {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it("首次打开到整批回包之间换账号，不交付任何列表，整页只需重建一次", async () => {
  request
    .mockResolvedValueOnce(me("first"))
    .mockResolvedValueOnce(me("second"))
    .mockResolvedValueOnce(me("second"));
  const gate = mailboxAccount(actions, changed);
  await expect(gate.actions.list()).rejects.toThrow("登录账号已变化");
  await expect(gate.verify(new AbortController().signal)).rejects.toThrow("登录账号已变化");
  expect(changed).toHaveBeenCalledOnce();
  expect(list).toHaveBeenCalledOnce();
  for (const [url] of request.mock.calls) expect(url).toBe("/api/account/me");
});

it("轮询换号或退出后不把新收件箱挂到原来的侧栏", async () => {
  for (const response of [
    me("second"),
    Response.json({ error: { code: "unauthorized" } }, { status: 401 }),
  ]) {
    request
      .mockResolvedValueOnce(me("first"))
      .mockResolvedValueOnce(me("first"))
      .mockResolvedValueOnce(response);
    const gate = mailboxAccount(actions, changed);
    expect(await gate.actions.list()).toBe(data);
    await expect(gate.actions.list()).rejects.toThrow("登录账号已变化");
  }
  expect(changed).toHaveBeenCalledTimes(2);
});

it("首次未登录不自行重载，避免进入刷新循环", async () => {
  request.mockResolvedValueOnce(
    Response.json({ error: { code: "unauthorized" } }, { status: 401 }),
  );
  const gate = mailboxAccount(actions, changed);
  await expect(gate.actions.list()).rejects.toMatchObject({ code: "unauthorized" });
  expect(changed).not.toHaveBeenCalled();
  expect(list).not.toHaveBeenCalled();
});

function focusChecks() {
  const verify = vi.fn<(signal: AbortSignal) => Promise<void>>().mockResolvedValue(undefined);
  const checking = vi.fn();
  const fail = vi.fn();
  const stop = watchMailboxFocus({ verify, checking, fail });
  const focus = () => window.dispatchEvent(new Event("focus"));
  const blur = () => window.dispatchEvent(new Event("blur"));
  return { verify, checking, fail, stop, focus, blur };
}

it("只有窗口离开又回到前台才核对本人，输入框聚焦不重新加载整批", async () => {
  const view = focusChecks();
  view.focus();
  expect(view.verify).not.toHaveBeenCalled();
  view.blur();
  view.focus();
  view.focus();
  expect(view.verify).toHaveBeenCalledOnce();
  expect(view.checking.mock.calls).toEqual([[true]]);
  await Promise.resolve();
  expect(view.checking.mock.calls).toEqual([[true], [false]]);
  expect(view.fail).not.toHaveBeenCalled();
  view.stop();
});

it("迟到的失败不能揭开新一轮核对，当前核对失败时先收回旧内容", async () => {
  const view = focusChecks();
  view.verify.mockRejectedValueOnce(Error()).mockRejectedValueOnce(Error());
  view.blur();
  view.focus();
  view.blur();
  view.focus();
  expect(view.verify.mock.calls[0][0].aborted).toBe(true);
  await Promise.resolve();
  expect(view.fail).toHaveBeenCalledOnce();
  expect(view.checking.mock.calls).toEqual([[true], [true], [false]]);
  expect(view.fail.mock.invocationCallOrder[0]).toBeLessThan(
    view.checking.mock.invocationCallOrder[2],
  );
  view.stop();
});
