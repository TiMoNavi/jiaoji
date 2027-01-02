import { randomUUID } from "node:crypto";
import type * as React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EventProfileScope } from "@jiaoji/web-kit/contacts";
import { Candidate } from "../src/discover/actions";
import type { Desk } from "../src/discover/deck";

// 只保留阅读器的选择。每次挂回卡片都换新的失效处理，模拟切回前台后恢复原批推荐。
const hooks = vi.hoisted(() => ({
  context: null as unknown,
  host: false,
  reading: false,
  selection: undefined as unknown,
  serial: { current: 0 },
  stops: [] as (() => void)[],
}));
vi.mock("react", async (load) => ({
  ...(await load<typeof React>()),
  useContext: () => hooks.context,
  useState: (value: unknown) => {
    if (!hooks.host) return [value, () => {}];
    return [
      hooks.selection,
      (next: unknown) => {
        hooks.selection = typeof next === "function" ? next(hooks.selection) : next;
      },
    ];
  },
  useRef: (value: unknown) => (hooks.host ? hooks.serial : { current: value }),
  useCallback: (fn: unknown) => fn,
  useEffectEvent: (fn: unknown) => fn,
  useLayoutEffect: (fn: () => void) => fn(),
  useEffect: (fn: () => void | (() => void)) => {
    if (!hooks.reading) return;
    const stop = fn();
    if (stop) hooks.stops.push(stop);
  },
}));

const batch = {};
const viewer = randomUUID();
const event = randomUUID();
const candidate = {
  id: randomUUID(),
  recommendation_id: randomUUID(),
  display_name: "纸桥同学",
  reason: "一起画地图",
  kind: "help" as const,
};
const detail = vi.fn<() => Promise<Response>>();
const denied = () =>
  Response.json({ error: { code: "not_found", message: "已撤下" } }, { status: 404 });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  detail.mockReset().mockImplementation(async () => denied());
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === "/api/account/me") return Response.json({ id: viewer });
    if (path.startsWith("/api/contacts/inbox?"))
      return Response.json({ incoming: [], outgoing: [], contacts: [] });
    if (path.startsWith("/api/match/people/")) return detail();
    throw new Error("不应读取其他地址");
  });
});

afterEach(() => {
  for (const stop of hooks.stops.splice(0)) stop();
  hooks.selection = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function render(current = batch, person = candidate) {
  hooks.context = null;
  const scope = EventProfileScope({ batch: current, viewer, children: null }) as React.JSX.Element;
  hooks.host = true;
  const provider = scope.type(scope.props);
  hooks.host = false;
  hooks.context = provider.props.value;
  const expire = vi.fn();
  const desk = {
    event,
    page: { batchKey: current },
    hand: { expire },
    mail: { items: {}, refresh: vi.fn() },
    requests: {},
  } as unknown as Desk;
  const face = Candidate({ desk, person }).props.children[0];
  return { expire, open: () => face.props.view.show(true), dialog: provider.props.children[1] };
}

async function check() {
  const { dialog } = render();
  expect(dialog).toBeTruthy();
  hooks.reading = true;
  dialog.type(dialog.props);
  hooks.reading = false;
  await vi.advanceTimersByTimeAsync(0);
}

it("发现页完整画像 404 立即收回弹层，并让同批次当前人物卡走原失效处理", async () => {
  const old = render();
  old.open();
  await check();
  expect(detail).toHaveBeenCalledOnce();
  const current = render();
  expect(current.expire).toHaveBeenCalledOnce();
  expect(current.dialog).toBeFalsy();
  expect(old.expire).not.toHaveBeenCalled();
});

it("短暂不可用保留重试弹层，不会划掉这张推荐", async () => {
  detail.mockResolvedValueOnce(
    Response.json({ error: { code: "unavailable", message: "稍后再试" } }, { status: 503 }),
  );
  render().open();
  await check();
  const current = render();
  expect(current.expire).not.toHaveBeenCalled();
  expect(current.dialog).toBeTruthy();
});

it("上批次的撤权结果不能清除新批次或不同推荐编号的卡", async () => {
  render().open();
  await check();
  expect(render({}).expire).not.toHaveBeenCalled();
  const changed = render(batch, { ...candidate, recommendation_id: randomUUID() });
  expect(changed.expire).not.toHaveBeenCalled();
  expect(changed.dialog).toBeFalsy();
});

it("同一人重新打开画像后，前次晚到的拒绝不能关闭新弹层", async () => {
  const response = Promise.withResolvers<Response>();
  detail.mockReturnValueOnce(response.promise);
  render().open();
  await check();
  expect(detail).toHaveBeenCalledOnce();
  render().open();
  response.resolve(denied());
  await vi.advanceTimersByTimeAsync(0);
  const current = render();
  expect(current.expire).not.toHaveBeenCalled();
  expect(current.dialog).toBeTruthy();
});
