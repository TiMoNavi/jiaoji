import type { EventSummary, MyEvents } from "@jiaoji/schema";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useOrganizerMemberCount } from "../src/components/flow/organizer-count";
import { useNavigation } from "../src/components/flow/shell-nav";

// 模拟同一份侧栏在详情、会话、路由分别就绪后重绘，活动列表和卡片走实际的导航代码。
const view = vi.hoisted(() => ({
  state: [] as unknown[],
  index: 0,
  report: null as ((id: string, count: number) => void) | null,
  dependencies: [] as unknown[],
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
  useEffect: () => {},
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

function navigation(source: MyEvents | null = events, account = "host", event = first) {
  view.index = 0;
  const result = useNavigation({
    router: {} as Parameters<typeof useNavigation>[0]["router"],
    events: source,
    event: source ? event : null,
    scope: source ? account : null,
    current: "events",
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
  view.state = [];
  view.dependencies = [];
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
