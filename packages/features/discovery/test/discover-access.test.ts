import { randomUUID } from "node:crypto";
import { api, ApiFailure } from "@jiaoji/api-client";
import type { PersonDetail } from "@jiaoji/schema";
import { it, expect, vi, beforeEach } from "vitest";
import { parseRoute } from "../src/discover/route";
import { loadPage, type Ready } from "../src/discover/load";
import { fallback, portraitOf } from "../src/discover/portrait";
import { canTalk } from "../src/discover/choices";
import { nextCheck, readBatch } from "../src/discover/watch";
import { preferences } from "../src/discover/requests";

vi.mock("@jiaoji/api-client", async (original) => ({ ...(await original()), api: vi.fn() }));
const call = vi.mocked(api);
const event = randomUUID(),
  activity = randomUUID(),
  team = randomUUID();
const base = "/match/events/" + event,
  homePath = "/events/" + event + "/home",
  boards = "/events/" + event + "/activities";
const route = { event, via: "discover" as const };
const as_of = "2031-09-16T02:20:00Z";
const sample = {
  event_id: event,
  as_of,
  current_phase: "break",
  phase_version: 3,
  ended: false,
  poster: { title: "纸桥漫游会" },
  profile: { state: "published" },
  recommend: { state: "available", via: "discover" },
  phases: [{ id: "break" }],
  slots: [{ kind: "team", status: "available" }],
};
const empty = {
  event_id: event,
  phase_id: "break",
  phase_version: 3,
  paused: false,
  ended: false,
  items: [],
};
const approved = {
  id: team,
  name: "纸桥队",
  remaining: 1,
  gaps: ["录像", "摄影"],
  recruitment_open: true,
};
const board = {
  kind: "team",
  id: activity,
  open: true,
  data: { my_team_id: team, teams: [approved] },
};
const scene = new Map<string, unknown>();
const paths = () => call.mock.calls.map(([path]) => path);
const enter = (params = route) => loadPage(params, new AbortController().signal);
const teams = () => loadPage({ ...route, via: "team" }, new AbortController().signal);

beforeEach(() => {
  scene.clear();
  scene.set(homePath, sample);
  scene.set("/events", {
    organized: [],
    joined: [{ id: event, status: "published", state: "active", code: "BRG678" }],
  });
  scene.set(base + "/needs", {
    default_visibility: "recommendation_only",
    writable: true,
    items: [],
  });
  scene.set(base + "/discover", empty);
  scene.set(boards, { items: [board] });
  call.mockReset();
  call.mockImplementation(async (path) => {
    const value = scene.get(path);
    if (value instanceof Error) throw value;
    if (!value) throw new Error("虚构数据中没有对应请求");
    return value;
  });
});

it.each(["empty", "draft"])(
  "画像状态为 %s 时两个入口都不请求卡、队伍、名单和需要",
  async (state) => {
    scene.set(homePath, { ...sample, profile: { state }, recommend: { state: "locked" } });
    expect((await enter()).state).toBe("locked");
    expect((await teams()).state).toBe("locked");
    expect(paths()).toEqual([homePath, "/events", homePath, "/events"]);
  },
);
it.each(["unauthorized", "forbidden", "not_found", "unavailable"] as const)(
  "入口 %s 不请求人物，不能保存需要",
  async (code) => {
    scene.set(homePath, new ApiFailure(code, "无法查看本场"));
    const page = await enter();
    expect(page.state).toBe("error");
    if (page.state === "error") expect(page.login).toBe(code === "unauthorized");
    expect(paths()).toEqual([homePath, "/events"]);
  },
);
it("当前时段暂时不可核对时不会误导去做画像", async () => {
  scene.set(homePath, { ...sample, profile: { state: "unavailable" } });
  expect((await enter()).state).toBe("error");
  expect(paths()).not.toContain(base + "/discover");
});
it("本场隐藏画像但确认已发布时可进推荐及回顾，关闭找人、未发布或无法核验时不查询候选", async () => {
  const home = {
    ...sample,
    profile: { state: "unavailable" },
    entrances: { profile: false, people: true },
  };
  scene.set(homePath, home);
  expect((await enter()).state).toBe("ready");
  scene.set(homePath, { ...home, ended: true, recommend: { state: "history" } });
  scene.set(base + "/discover", { ...empty, ended: true });
  expect((await loadPage({ ...route, via: "history" }, new AbortController().signal)).state).toBe(
    "ready",
  );
  call.mockClear();
  scene.set(homePath, { ...home, recommend: { state: "locked" } });
  expect((await enter()).state).toBe("locked");
  scene.set(homePath, { ...home, recommend: { state: "unavailable" } });
  expect((await enter()).state).toBe("error");
  scene.set(homePath, { ...home, entrances: { profile: false, people: false } });
  expect((await enter()).state).toBe("error");
  expect(paths()).toEqual([homePath, "/events", homePath, "/events", homePath, "/events"]);
});
it("发布后发现只读本人本场需要和本批，不批量拉详情、不调用模型", async () => {
  const page = await enter();
  expect(page).toMatchObject({
    state: "ready",
    back: "/e/BRG678",
    needs: { default_visibility: "recommendation_only" },
  });
  expect(paths()).toEqual([homePath, "/events", base + "/needs", base + "/discover"]);
  for (const [, method, , signal] of call.mock.calls) {
    expect(method).toBe("GET");
    expect(signal).toBeInstanceOf(AbortSignal);
  }
});
it("活动主页只给队伍入口时选择本人唯一招募队伍，切换缺口使用数字", async () => {
  const url = base + "/teams/" + activity + "/" + team + "/people";
  scene.set(url, empty);
  const page = await teams();
  expect(page).toMatchObject({ state: "ready", route: { event, via: "team", team, activity } });
  scene.set(url + "?gap=1", empty);
  const second = await loadPage(
    { event, via: "team", activity, team, gap: 1 },
    new AbortController().signal,
  );
  expect(second.state).toBe("ready");
  expect(paths().at(-1)).toBe(url + "?gap=1");
  expect(paths().join(" ")).not.toContain("摄影");
});
it("补填需要后仍从第二个组队实例进入，原入口关掉时不能选第一项", async () => {
  const first = randomUUID();
  const slots = [first, activity].map((instance_id) => ({ ...sample.slots[0], instance_id }));
  scene.set(homePath, { ...sample, slots });
  scene.set(boards, { items: [{ ...board, id: first }, board] });
  const target = { event, via: "team" as const, activity, team, gap: 1 };
  const url = base + "/teams/" + activity + "/" + team + "/people?gap=1";
  scene.set(url, empty);
  const signal = new AbortController().signal;
  const page = await loadPage(target, signal);
  expect(page).toMatchObject({ state: "ready", route: target });
  if (page.state !== "ready") throw new Error("未进入队伍");
  expect((await loadPage(page.route, signal)).state).toBe("ready");
  expect(paths().filter((path) => path.includes("/people"))).toEqual([url, url]);
  call.mockClear();
  scene.set(homePath, { ...sample, slots: [slots[0], { ...slots[1], status: "closed" }] });
  expect((await loadPage(page.route, signal)).state).toBe("choose");
  expect(paths()).toEqual([homePath, "/events"]);
});
it("活动以同类同状态实例替换后，丢弃旧推荐且不自动取新批次", async () => {
  const signal = new AbortController().signal;
  scene.set("/account/me", { id: randomUUID() });
  const change = () =>
    scene.set(homePath, { ...sample, slots: [{ ...sample.slots[0], instance_id: randomUUID() }] });
  change();
  const { batch } = await readBatch(route, signal);
  expect(batch).toBeTruthy();
  call.mockClear();
  change();
  expect((await readBatch(route, signal, batch)).page.state).toBe("error");
  expect(paths()).not.toContain(base + "/discover");
});
it("主页撤回本队招募资格时，即使队伍列表仍开放也不查询候选", async () => {
  const progress = {
    kind: "team",
    activity_id: activity,
    status: "completed",
    joined: true,
    remaining: 1,
    can_find_teammates: false,
  };
  scene.set(homePath, {
    ...sample,
    slots: [{ kind: "team", status: "completed", instance_id: activity, activity: progress }],
  });
  expect((await teams()).state).toBe("choose");
  expect(paths().some((path) => path.includes("/people"))).toBe(false);
});
it("失去招募资格或指定他人队伍时不查询候选", async () => {
  scene.set(boards, {
    items: [{ ...board, data: { my_team_id: team, teams: [{ ...approved, remaining: 0 }] } }],
  });
  expect((await teams()).state).toBe("choose");
  scene.set(boards, { items: [board] });
  const wrong = await loadPage(
    { event, via: "team", activity, team: randomUUID() },
    new AbortController().signal,
  );
  expect(wrong.state).toBe("choose");
  expect(paths().some((path) => path.includes("/people"))).toBe(false);
});
it("有多支可招募的队伍时不替本人决定", async () => {
  scene.set(boards, { items: [board, { ...board, id: randomUUID() }] });
  const page = await teams();
  expect(page.state).toBe("choose");
  expect(paths()).toEqual([homePath, "/events", boards]);
});
it("活动结束后不请求队内推荐、失效方向和新介绍", async () => {
  scene.set(homePath, { ...sample, ended: true, recommend: { state: "history" } });
  scene.set(base + "/discover", { ...empty, ended: true });
  scene.set(base + "/needs", { default_visibility: "members", writable: false, items: [] });
  expect((await teams()).state).toBe("choose");
  const page = await loadPage({ ...route, direction: randomUUID() }, new AbortController().signal);
  expect(page.state).toBe("ready");
  expect(paths()).not.toContain(boards);
  expect(paths().at(-1)).toBe(base + "/discover");
});
it("恢复时段和需要过期优先取最近一次，其他时候只检查活动状态", async () => {
  const ready = (await enter()) as Ready;
  expect(nextCheck(ready)).toEqual({ reload: false, delay: 45250 });
  ready.home = { ...ready.home, next_phase_at: "2031-09-16T02:20:08Z" };
  expect(nextCheck(ready)).toEqual({ reload: true, delay: 8250 });
});
it("恢复页面仅核对原批次，换人、换方向、换活动或时段变化均不重取推荐", async () => {
  const signal = new AbortController().signal;
  const reader = randomUUID();
  scene.set("/account/me", { id: reader });
  const { batch } = await readBatch(route, signal);
  expect(batch).toBeTruthy();
  call.mockClear();
  const resumed = await readBatch(route, signal, batch);
  expect(resumed.page).toMatchObject({ state: "ready", returning: true });
  expect(paths()).toEqual(["/account/me", homePath, "/events", base + "/needs"]);
  for (const other of [
    { direction: "interest" },
    { event: randomUUID() },
    { via: "history" as const },
  ])
    expect((await readBatch({ ...route, ...other }, signal, batch)).page.state).toBe("error");
  scene.set(homePath, { ...sample, phase_version: 4 });
  expect((await readBatch(route, signal, batch)).page.state).toBe("error");
  scene.set("/account/me", { id: randomUUID() });
  expect((await readBatch(route, signal, batch)).page.state).toBe("error");
  expect((await readBatch(route, signal, null)).page.state).toBe("error");
  expect(paths()).not.toContain(base + "/discover");
});
it("回到队伍只核对原队伍与缺口，离队后不从其他队伍自动推荐", async () => {
  const signal = new AbortController().signal;
  scene.set("/account/me", { id: randomUUID() });
  const target = { via: "team" as const, event, activity, team, gap: 0 };
  scene.set(base + "/teams/" + activity + "/" + team + "/people?gap=0", empty);
  const { batch } = await readBatch(target, signal);
  expect(batch).toBeTruthy();
  call.mockClear();
  expect((await readBatch(target, signal, batch)).page.state).toBe("ready");
  expect((await readBatch({ ...target, gap: 1 }, signal, batch)).page.state).toBe("error");
  scene.set(boards, { items: [] });
  expect((await readBatch(target, signal, batch)).page.state).toBe("choose");
  expect(paths().some((path) => path.includes("/people") || path.endsWith("/discover"))).toBe(
    false,
  );
});
it("助手未明确开放就隐藏，旧服务仅在对话入口显示", async () => {
  const { home } = (await enter()) as Ready;
  expect(canTalk(home)).toBe(false);
  const talk = { ...home, recommend: { ...home.recommend, via: "talk" as const } };
  expect(canTalk(talk)).toBe(true);
  expect(canTalk({ ...talk, assistants: null })).toBe(false);
  expect(canTalk({ ...talk, assistants: { people: false, activity: true } })).toBe(false);
  expect(canTalk({ ...home, assistants: { people: true, activity: false } })).toBe(true);
  expect(canTalk({ ...talk, ended: true })).toBe(false);
});
it("只渲染当前读者的活动发布版头像，无权、外链和跨场都用现有默认图", () => {
  const mediaId = randomUUID(),
    handle = "zhi-yao";
  const url = "/api/profiles/" + handle + "/media/" + mediaId + "?event_id=" + event;
  function source(src?: string, view = "event", publishedNo = 1, scope: string | null = "global") {
    return {
      page: {
        ...(scope && { scope }),
        meta: { view, publishedNo },
        owner: { handle, avatar: { src, mediaId } },
      },
    } as PersonDetail;
  }
  const avatar = "/api/avatars/" + handle;
  const uploaded = avatar + "?v=1782000000000";
  expect(portraitOf(event, source(avatar))).toBe(avatar);
  expect(portraitOf(event, source(uploaded))).toBe(uploaded);
  expect(portraitOf(event, source(uploaded, "event", 1, "event:" + event))).toBe(uploaded);
  expect(portraitOf(event, source(uploaded, "event", 1, "event:" + randomUUID()))).toBe(fallback);
  expect(portraitOf(event, source(uploaded, "event", 1, null))).toBe(fallback);
  for (const invalid of [
    undefined,
    "",
    "//example.invalid/avatar",
    avatar + "#extra",
    uploaded + "&other=1",
    uploaded + "?v=2",
    avatar + "?v=bad",
    avatar + "2?v=1",
  ])
    expect(portraitOf(event, source(invalid))).toBe(fallback);
  expect(portraitOf(event, source(url))).toBe(url);
  expect(portraitOf(randomUUID(), source(url))).toBe(fallback);
  expect(portraitOf(event, source(url, "owner"))).toBe(fallback);
  expect(portraitOf(event, source(url, "event", 0))).toBe(fallback);
  expect(portraitOf(event, source("https://example.invalid/p.png"))).toBe(
    "/avatars/default-circle.png",
  );
});
it("免打扰和今日上限仅本人设置，不提交额外个人信息", async () => {
  const path = "/match/exposure";
  const limit = { quiet: true, max_intros_today: 0 };
  scene.set(path, { ...limit, time_zone: "UTC" });
  expect(await preferences()).toMatchObject(limit);
  await preferences(limit);
  expect(call).toHaveBeenLastCalledWith(path, "PUT", limit, expect.any(AbortSignal));
});
it("回顾别名只有活动结束后才查历史，不能靠旧链接开启新推荐或需要写入", async () => {
  const history = parseRoute("event=" + event + "&via=history")!;
  expect(history).toMatchObject({ event, via: "history" });
  expect((await loadPage(history, new AbortController().signal)).state).toBe("error");
  expect(paths()).not.toContain(base + "/discover");
  scene.set(homePath, { ...sample, ended: true, recommend: { state: "history" } });
  scene.set(base + "/discover", { ...empty, ended: true });
  const page = await loadPage(history, new AbortController().signal);
  expect(page).toMatchObject({ state: "ready", feed: { ended: true }, needs: { writable: false } });
  expect(paths().at(-1)).toBe(base + "/discover");
  expect(parseRoute("event=" + event + "&via=history&direction=interest")).toBeNull();
});
it("主办方提前切到回顾时不借用发现入口发新推荐", async () => {
  scene.set(homePath, { ...sample, recommend: { state: "history" } });
  const page = await enter();
  expect(page.state).toBe("error");
  expect(paths()).not.toContain(base + "/discover");
});
