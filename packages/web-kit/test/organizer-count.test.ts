import type { EventSummary, MyEvents } from "@jiaoji/schema";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useOrganizerMemberCount } from "../src/components/flow/organizer-count";
import { useNavigation } from "../src/components/flow/shell-nav";
import { openThread, recordThread, listThreads } from "../src/lib/threads";

// 模拟同一份侧栏在详情、会话、路由分别就绪后重绘，活动列表和卡片走实际的导航代码。
const view = vi.hoisted(() => ({
  state: [] as unknown[],
  index: 0,
  report: null as ReturnType<typeof useNavigation>["report"] | null,
  dependencies: [] as unknown[],
  effects: [] as (() => () => void)[],
}));

vi.mock("react", async (load) => ({
  ...(await load<Record<string, unknown>>()),
  useState(initial: unknown) {
    const index = view.index++;
    if (!(index in view.state)) view.state[index] = initial;
    return [
      view.state[index],
      (next: unknown) => {
        view.state[index] = typeof next === "function" ? next(view.state[index]) : next;
      },
    ];
  },
  useEffect: (start: () => () => void) => view.effects.push(start),
  useMemo: (make: () => unknown) => make(),
  useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read(),
  useContext: () => view.report,
  useCallback(callback: unknown, dependencies: unknown[]) {
    const index = view.index++;
    const saved = view.state[index] as { callback: unknown; dependencies: unknown[] } | undefined;
    if (saved && dependencies.every((value, i) => value === saved.dependencies[i]))
      return saved.callback;
    view.state[index] = { callback, dependencies };
    return callback;
  },
  useLayoutEffect(run: () => void, dependencies: unknown[]) {
    if (dependencies.every((value, i) => value === view.dependencies[i])) return;
    view.dependencies = dependencies;
    run();
  },
}));

vi.mock("../src/lib/session", async (load) => ({
  ...(await load<Record<string, unknown>>()),
  matchesPageAccount: (id: string) => id === "host",
}));

const scene = (id: string, count: number): EventSummary => ({
  id,
  status: "published",
  code: null,
  title: id,
  starts_at: null,
  ends_at: null,
  location: "",
  role: "organizer",
  state: "active",
  member_count: count,
});
const first = scene("paper", 2);
const second = scene("boat", 8);
const joined = { ...scene("book", 12), role: "member" as const };
const events = { organized: [first, second], joined: [joined] };

function navigation(
  source: MyEvents | null = events,
  account = "host",
  event = first,
  current: "events" | "chat" | "find" = "events",
) {
  view.index = 0;
  const result = useNavigation({
    router: {} as Parameters<typeof useNavigation>[0]["router"],
    events: source,
    event: source ? event : null,
    scope: source ? account : null,
    current,
    path: window.location.pathname,
  });
  view.report = result.report;
  return { ...result, card: result.groups.at(-1)?.items[0] };
}

beforeEach(() => {
  vi.stubGlobal("window", { location: { pathname: "/organizer/PAPER/" } });
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(() => {
  vi.useRealTimers();
  view.state = [];
  view.dependencies = [];
  view.effects = [];
  view.report = null;
  vi.unstubAllGlobals();
});

it("详情先到也能同步到侧栏，后续报名和退出只更新人数，同值不重建列表", () => {
  navigation(null);
  useOrganizerMemberCount(first.id, 3);
  const ready = navigation();
  useOrganizerMemberCount(first.id, 3);
  const next = navigation();
  expect(next.card).toMatchObject({ feature: { meta: "3 人报名 · 我主办" } });
  expect(next.report).toBe(ready.report);
  expect(next.listed[1].ev).toBe(second);
  expect(next.listed[2].ev).toBe(joined);
  next.report(first.id, 3);
  expect(navigation().listed[0].ev).toBe(next.listed[0].ev);
  useOrganizerMemberCount(first.id, 4);
  expect(navigation().card).toMatchObject({ feature: { meta: "4 人报名 · 我主办" } });
  useOrganizerMemberCount(first.id, 0);
  expect(navigation().card).toMatchObject({ feature: { meta: "0 人报名 · 我主办" } });
  expect(first.member_count).toBe(2);
  expect(fetch).not.toHaveBeenCalled();
});

it("切场后不接收上场晚到的数据，切回保留原场人数，也不修改参加者卡片", () => {
  const previous = navigation();
  useOrganizerMemberCount(first.id, 3);
  window.location.pathname = "/organizer/boat";
  navigation(events, "host", second);
  useOrganizerMemberCount(second.id, 9);
  previous.report(first.id, 99);
  expect(navigation(events, "host", second).card).toMatchObject({
    label: second.title,
    feature: { meta: "9 人报名 · 我主办" },
  });
  window.location.pathname = "/organizer/book";
  useOrganizerMemberCount(joined.id, 1);
  const participant = navigation(events, "host", joined);
  expect(participant.listed[2].ev).toBe(joined);
  expect(participant.card).toMatchObject({ feature: { meta: "已报名 · 我参加" } });
  window.location.pathname = "/organizer/paper";
  expect(navigation().card).toMatchObject({ feature: { meta: "3 人报名 · 我主办" } });
});

it("新建和旧表单都选中办一场活动，点击进入统一的发布页", () => {
  const assign = vi.fn();
  for (const pathname of ["/organizer/new", "/organizer/new/form"]) {
    vi.stubGlobal("window", { location: { pathname, assign } });
    const page = navigation();
    expect(page.activeLabel).toBe("办一场活动");
    page.go("办一场活动");
    expect(assign).toHaveBeenLastCalledWith("/organizer/new");
  }
});

function openHistoryFromForm() {
  const assign = vi.fn();
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal("window", {
    location: { pathname: "/organizer/new", assign },
    dispatchEvent: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    confirm: () => true,
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  recordThread("host", "event", {
    conversationId: "draft",
    entries: [{ kind: "me", text: "我的旧对话" }],
    round: 1,
  });
  openThread("host", listThreads("host")[0]!);
  navigation();
  return { assign, stop: view.effects[0]!() };
}

function previousConversation() {
  for (const group of navigation().groups) {
    for (const item of group.items) {
      if (item.label === "我的旧对话" && "onDelete" in item && typeof item.onDelete === "function")
        return item.onDelete;
    }
  }
}

it("切换到旧对话才选中记录，在新建页删除历史仍留在本页", async () => {
  const { assign, stop } = openHistoryFromForm();
  await vi.waitFor(() => expect(previousConversation()).toBeDefined());
  expect(navigation().activeLabel).toBe("办一场活动");
  navigation().go("我的旧对话");
  expect(assign).toHaveBeenCalledWith("/organizer/new/chat");
  window.location.pathname = "/organizer/new/chat";
  expect(navigation().activeLabel).toBe("我的旧对话");
  window.location.pathname = "/organizer/new/form";
  previousConversation()!();
  expect(listThreads("host")).toHaveLength(0);
  expect(assign).toHaveBeenCalledOnce();
  stop();
});

it("侧栏分清手动推进和时间待定", () => {
  const manual = { ...first, untimed: true };
  const pending = { ...first, time_pending: true };
  const card = (event: EventSummary) =>
    navigation({ organized: [event], joined: [] }, "host", event).card;
  expect(card(manual)).toMatchObject({ feature: { kicker: "进行中", live: true } });
  expect(card(pending)).toMatchObject({ feature: { kicker: "报名中 · 时间待定", live: false } });
});

function reportEvent(event: EventSummary, clockStage?: string) {
  useOrganizerMemberCount(
    event.id,
    event.member_count,
    {
      id: event.id,
      status: event.status,
      info: {
        starts_at: event.starts_at,
        ends_at: event.ends_at,
        time_pending: event.time_pending,
        untimed: event.untimed,
      },
    },
    clockStage,
  );
}

it("没有人改资料时，管理页跨过起止点也会更新侧栏，结束后换到下一场", () => {
  vi.useFakeTimers();
  const at = (hours: number) => new Date(Date.UTC(2027, 0, 2, hours));
  vi.setSystemTime(at(0));
  const timed = { ...first, starts_at: at(1).toISOString(), ends_at: at(2).toISOString() };
  const next = { ...second, starts_at: at(3).toISOString() };
  const source = { organized: [timed, next], joined: [] };
  const read = () => navigation(source, "host", timed);
  read();
  reportEvent(timed, "未开始");
  expect(read().listed[0].ev).toBe(timed);
  vi.setSystemTime(at(1));
  reportEvent(timed, "进行中");
  const started = read();
  expect(started.event).not.toBe(timed);
  expect(started.card).toMatchObject({ label: timed.title, feature: { live: true } });
  reportEvent(timed, "进行中");
  expect(read().event).toBe(started.event);
  vi.setSystemTime(at(2));
  reportEvent(timed, "已结束");
  const ended = read();
  expect(ended.listed.map(({ id }) => id)).toEqual([next.id]);
  expect(ended.event).toBe(next);
  expect(ended.card).toMatchObject({ label: next.title, feature: { live: false } });
  expect(fetch).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("同一场变为待定、恢复手动或结束，人数不变也立即更新卡片和当前场次", () => {
  const live = { ...first, untimed: true };
  const pending = { ...first, time_pending: true };
  const source = { organized: [live], joined: [] };
  const read = () => navigation(source, "host", live);
  expect(read().card).toMatchObject({ feature: { live: true } });
  reportEvent(pending);
  const changed = read();
  expect(changed.card).toMatchObject({ feature: { live: false, kicker: "报名中 · 时间待定" } });
  expect(changed.event?.time_pending).toBe(true);
  reportEvent(pending);
  expect(read().event).toBe(changed.event);
  reportEvent(live);
  expect(read().card).toMatchObject({ feature: { live: true } });
  reportEvent({ ...live, ends_at: new Date(0).toISOString() });
  expect(read().listed).toHaveLength(0);
  expect(read().event).toBeNull();
  expect(source.organized[0]).toBe(live);
  expect(fetch).not.toHaveBeenCalled();
});

it("改期、取消后按最新时间重选主卡，不改变访谈和助手的指定场次", () => {
  const live = { ...first, untimed: true };
  const future = { ...second, starts_at: new Date(Date.now() + 86_400_000).toISOString() };
  const source = { organized: [live, future], joined: [joined] };
  const read = () => navigation(source, "host", live);
  read();
  reportEvent({ ...first, time_pending: true });
  expect(read().event?.id).toBe(future.id);
  expect(read().card).toMatchObject({ label: future.title });
  for (const current of ["find", "chat"] as const) {
    expect(navigation(source, "host", joined, current).event).toBe(joined);
  }
  reportEvent({ ...first, starts_at: new Date(Date.now() - 60_000).toISOString() });
  expect(read().event?.id).toBe(first.id);
  reportEvent({ ...first, status: "cancelled" });
  expect(read().event?.id).toBe(future.id);
  expect(read().listed.map((row) => row.id)).toEqual([future.id, joined.id]);
  window.location.pathname = "/organizer/boat";
  reportEvent(live);
  expect(read().event?.id).toBe(future.id);
});

it("场次编号或登录账号不符时忽略更新，重新加载不得沿用旧状态", () => {
  const source = { organized: [first], joined: [] };
  const live = { ...first, untimed: true };
  const original = navigation(source);
  useOrganizerMemberCount(first.id, 99, { id: second.id, status: "cancelled", info: second });
  expect(navigation(source).listed[0].ev).toBe(first);
  reportEvent(live);
  expect(navigation(source).event?.untimed).toBe(true);
  expect(navigation(source, "other").listed[0].ev).toBe(first);
  original.report(first.id, 9, { status: "cancelled", starts_at: null, ends_at: null });
  reportEvent(live);
  expect(navigation(source, "other").listed[0].ev).toBe(first);
  navigation(source);
  reportEvent(live);
  const refreshed = navigation({ ...source });
  expect(refreshed.listed[0].ev).toBe(first);
});

it("换账号或重读列表，旧回调和原账号的详情不能覆盖新列表", () => {
  const old = navigation();
  useOrganizerMemberCount(first.id, 3);
  const fresh = { ...events, organized: [scene(first.id, 5)] };
  navigation(fresh);
  old.report(first.id, 4);
  expect(navigation(fresh).listed[0].ev.member_count).toBe(5);
  const before = navigation(fresh);
  useOrganizerMemberCount(first.id, 6);
  expect(navigation(fresh).listed[0].ev.member_count).toBe(6);
  navigation(fresh, "other");
  before.report(first.id, 7);
  useOrganizerMemberCount(first.id, 6);
  expect(navigation(fresh, "other").listed[0].ev.member_count).toBe(5);
});
