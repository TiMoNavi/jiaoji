import { getEventListeners } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { previewHistory } from "../src/create-event/invitation-preview";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function environment(path: string, legacy: boolean) {
  const location = { href: "https://paper.invalid" + path };
  const navigation = legacy ? undefined : { currentEntry: { key: "原记录" } };
  const history = {
    state: { route: "原页面" },
    pushState: vi.fn(() => {
      if (navigation) navigation.currentEntry.key = "预览";
    }),
    back: vi.fn(),
  };
  let frame: (() => void) | undefined;
  const browser = Object.assign(new EventTarget(), {
    location,
    history,
    navigation,
    requestAnimationFrame: vi.fn((next: () => void) => {
      frame = next;
      return 1;
    }),
    cancelAnimationFrame: vi.fn(() => {
      frame = undefined;
    }),
  });
  vi.stubGlobal("window", browser);
  function pop() {
    if (navigation) navigation.currentEntry.key = "原记录";
    browser.dispatchEvent(new Event("popstate"));
  }
  return { browser, pop, paint: () => frame?.() };
}

const host = "/organizer/fixture#event-invite";
const success = "/organizer/new/form";

function opened(path = host, legacy = false) {
  const tools = environment(path, legacy);
  const page = Object.assign(new EventTarget(), { activeElement: {}, body: {} });
  const button = {
    ownerDocument: page,
    isConnected: true,
    focus: vi.fn(() => {
      page.activeElement = button;
    }),
  };
  const dialog = {
    open: true,
    close: vi.fn(() => {
      dialog.open = false;
      page.activeElement = button;
    }),
  };
  const finish = previewHistory(
    dialog as unknown as HTMLDialogElement,
    button as unknown as HTMLButtonElement,
  )!;
  function closed() {
    dialog.close();
    return finish();
  }
  function detached() {
    expect(getEventListeners(tools.browser, "popstate")).toHaveLength(0);
    expect(getEventListeners(page, "focusin")).toHaveLength(0);
    expect(getEventListeners(page, "pointerdown")).toHaveLength(0);
  }
  return { ...tools, page, button, dialog, finish, closed, detached };
}

it.each([host, success])("%s 点关闭或按 Escape 后，等同页返回清空焦点再补回", (path) => {
  const { browser, pop, paint, page, button, dialog, closed, detached } = opened(path);
  closed();
  expect(browser.history.back).toHaveBeenCalledOnce();
  expect(browser.requestAnimationFrame).not.toHaveBeenCalled();
  pop();
  expect(page.activeElement).toBe(button);
  page.activeElement = page.body;
  paint();
  expect(page.activeElement).toBe(button);
  expect(button.focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(browser.location.href).toBe("https://paper.invalid" + path);
  detached();
  pop();
  expect(dialog.close).toHaveBeenCalledOnce();
  expect(browser.requestAnimationFrame).toHaveBeenCalledOnce();
});

it.each([false, true])("浏览器返回只关闭内层，丢焦时仍能找回原按钮（旧版 %s）", (legacy) => {
  const { browser, pop, paint, page, button, dialog, finish, detached } = opened(host, legacy);
  pop();
  expect(dialog.close).toHaveBeenCalledOnce();
  page.activeElement = page.body;
  finish();
  paint();
  expect(page.activeElement).toBe(button);
  expect(browser.history.back).not.toHaveBeenCalled();
  detached();
});

it("没有 Navigation API 的浏览器关闭后也只回退一次，保留原生已经恢复的焦点", () => {
  const { browser, pop, paint, button, closed, detached } = opened(host, true);
  closed();
  pop();
  paint();
  expect(browser.history.back).toHaveBeenCalledOnce();
  expect(button.focus).not.toHaveBeenCalled();
  detached();
});

it.each(["focusin", "pointerdown"])("等返回时用户已触发 %s，后续失焦也不再干预", (action) => {
  const { page, button, pop, paint, closed, detached } = opened();
  closed();
  page.dispatchEvent(new Event(action));
  detached();
  pop();
  page.activeElement = page.body;
  paint();
  expect(button.focus).not.toHaveBeenCalled();
});

it.each(["焦点已移动", "按钮已卸载", "地址变化", "同地址其他记录", "预览重开或卸载"])(
  "%s 时放弃这次回焦",
  (change) => {
    const { browser, pop, paint, button, page, closed, detached } = opened();
    const dispose = closed();
    pop();
    page.activeElement = page.body;
    if (change === "焦点已移动") page.activeElement = {};
    if (change === "按钮已卸载") button.isConnected = false;
    if (change === "地址变化") browser.location.href += "-other";
    if (change === "同地址其他记录") browser.navigation!.currentEntry.key = "另一条记录";
    if (change === "预览重开或卸载") dispose?.();
    paint();
    expect(button.focus).not.toHaveBeenCalled();
    detached();
  },
);

it("关闭后返回未到就卸载，清掉等待中的监听", () => {
  const { closed, detached, browser, pop } = opened();
  const dispose = closed();
  dispose?.();
  detached();
  pop();
  expect(browser.requestAnimationFrame).not.toHaveBeenCalled();
});

it("浏览器拒绝返回时原生关闭仍生效，不遗留回焦监听", () => {
  const { browser, closed, detached, dialog, button } = opened();
  browser.history.back.mockImplementation(() => {
    throw new Error("浏览器拒绝返回");
  });
  expect(closed).not.toThrow();
  expect(dialog.open).toBe(false);
  expect(button.focus).not.toHaveBeenCalled();
  detached();
});

it("返回请求被忽略时仅清理，不在下一次导航时抢焦点", () => {
  vi.useFakeTimers();
  const { closed, page, detached, pop, browser, button } = opened();
  closed();
  page.activeElement = page.body;
  vi.runAllTimers();
  detached();
  pop();
  expect(browser.requestAnimationFrame).not.toHaveBeenCalled();
  expect(button.focus).not.toHaveBeenCalled();
});
