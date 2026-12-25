/* eslint-disable @typescript-eslint/no-explicit-any -- 测试里直接读 JSON 响应 */
import { events as table } from "@jiaoji/event/db";
import { users } from "@jiaoji/identity/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ACTIVITY_TOOLS, toMcpToolName } from "@jiaoji/schema";
import { createApp, spokenTime } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createActivityApi, createActivityModule } from "./support/local/activity";
import { createEventModule } from "./support/local/events";

const origin = "https://jiaoji.test";

describe("activity.* 工具：助手查活动现场", { timeout: 30_000 }, () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;
  let app: ReturnType<typeof createApp>["app"];
  let events: ReturnType<typeof createEventModule>;
  let activity: ReturnType<typeof createActivityModule>;
  const now = new Date("2027-03-19T10:10:00+08:00");
  let eventId: string;
  const who: Record<"host" | "ming" | "hong" | "lan" | "outsider", string> = {} as never;
  const made: Record<string, any> = {};

  const call = async (userId: string, method: string, path: string, body?: unknown) => {
    const res = await app.request(`${origin}/api${path}`, {
      method,
      headers: { Origin: origin, "Content-Type": "application/json", "X-Test-User": userId },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = res.status === 204 ? null : ((await res.json()) as any);
    expect(res.ok, JSON.stringify(data)).toBe(true);
    return data;
  };
  const base = () => `/events/${eventId}/activities`;
  const act = (userId: string, id: string, action: string, input: unknown) =>
    call(userId, "POST", `${base()}/${id}/actions`, { action, input, request_id: randomUUID() });
  const open = async (kind: string, config?: unknown, links?: unknown) =>
    (made[kind] = await call(who.host, "POST", base(), {
      kind,
      ...(config ? { config } : {}),
      ...(links ? { links } : {}),
    }));

  /** 以某个人的身份调用工具 */
  const ask = async (userId: string, name: string, input: unknown = {}) => {
    const tool = activity.tools.find((t) => t.definition.name === `activity_${name}`)!;
    const owner = { userId, conversationId: randomUUID(), turn: 1 };
    return (await tool.run(owner, input, { emitUi: async () => randomUUID() })) as any;
  };

  const session = (title: string, from: string, to: string | null, extra = {}) => ({
    id: randomUUID(),
    title,
    starts_at: `2027-03-19T${from}:00+08:00`,
    ends_at: to && `2027-03-19T${to}:00+08:00`,
    track: "主会场",
    location: "一楼",
    speaker: "",
    description: "",
    ...extra,
  });
  const sessions = [
    session("评审说明", "14:00", null, { speaker: "王评委" }),
    session("签到", "09:00", "10:00"),
    session("开幕式", "10:00", "10:30"),
  ];

  beforeAll(async () => {
    testDb = await createTestDb();
    db = testDb.db as unknown as Db;
    for (const [key, name] of [
      ["host", "主办"],
      ["ming", "小明"],
      ["hong", "小红"],
      ["lan", "小兰"],
      ["outsider", "路人"],
    ] as const) {
      who[key] = randomUUID();
      const handle = `u${who[key].slice(0, 8)}`;
      await db.insert(users).values({ id: who[key], displayName: name, handle, ageBand: "adult" });
    }
    events = createEventModule(db, async (r) => r.headers.get("X-Test-User"), origin, {
      clock: () => now,
    });
    activity = createActivityModule(db, async (r) => r.headers.get("X-Test-User"), origin, {
      clock: () => now,
    });
    app = createApp([events.register, activity.register]).app;
    const event = await call(who.host, "POST", "/events", {
      title: "春季黑客松",
      description: "两天做出原型",
      starts_at: "2027-03-19T09:00:00+08:00",
      ends_at: "2027-03-20T18:00:00+08:00",
      location: "杭州",
    });
    eventId = event.id;
    const { code } = await call(who.host, "POST", `/events/${eventId}/publish`);
    for (const id of [who.ming, who.hong, who.lan]) await call(id, "POST", `/invites/${code}/join`);
  }, 60_000);
  afterAll(async () => testDb?.pg.close());

  it("契约里的每个工具都有实现", () => {
    const names = activity.tools.map((t) => t.definition.name);
    for (const tool of ACTIVITY_TOOLS) expect(names).toContain(toMcpToolName(tool.name));
  });

  it("没参加活动的人什么都查不到；没开板块时照实说", async () => {
    for (const tool of ACTIVITY_TOOLS) {
      const name = tool.name.slice("activity.".length);
      const input = name === "person" ? { id: who.ming } : {};
      expect(await ask(who.outsider, name, input)).toEqual({ error: "用户现在没有参加活动" });
    }
    expect(await ask(who.ming, "schedule")).toMatchObject({
      items: [],
      note: "这场活动没有开日程",
    });
    expect((await ask(who.ming, "contest")).note).toContain("没有开比赛");
    expect((await ask(who.ming, "games")).note).toContain("没有打卡任务");
    const api = createActivityApi(db);
    expect(await api.pool({ event_id: eventId, scope: "checked_in" })).toEqual({ ids: null });
    expect(await api.pool({ event_id: eventId, scope: "no_team" })).toEqual({ ids: null });
    expect(await api.projects({ event_id: eventId })).toEqual({ items: [] });
  });

  it("日程：现在、接下来、关键词和本人收藏", async () => {
    await open("schedule", { items: sessions });
    await act(who.ming, made.schedule.id, "favorite", { item_id: sessions[0]!.id, on: true });
    const titles = async (user: string, input: unknown) =>
      (await ask(user, "schedule", input)).items.map((item: any) => item.title);
    expect(await titles(who.ming, {})).toEqual(["签到", "开幕式", "评审说明"]);
    expect(await titles(who.ming, { when: "now" })).toEqual(["开幕式"]);
    expect(await titles(who.ming, { when: "next" })).toEqual(["评审说明"]);
    expect(await titles(who.ming, { text: "王评委" })).toEqual(["评审说明"]);
    expect(await titles(who.ming, { when: "favorites" })).toEqual(["评审说明"]);
    expect(await titles(who.hong, { when: "favorites" })).toEqual([]);
  });

  it("时间由服务端写成北京时间的中文，存的是 UTC 也一样", () => {
    expect(spokenTime("2026-12-24T19:48:00.000Z")).toBe("12月25日（周五）凌晨3:48");
    expect(spokenTime("2026-12-25T12:05:00+08:00")).toBe("12月25日（周五）中午12:05");
    expect(spokenTime("2026-12-25T00:00:00+08:00")).toBe("12月25日（周五）凌晨0:00");
    expect(spokenTime("2026-12-25T21:30:00+08:00")).toBe("12月25日（周五）晚上9:30");
  });

  it("组队、项目和本人进度；团队项目写明几个人做的", async () => {
    await open("team", { max_size: 2, closes_at: null });
    await open("board", undefined, { teams: made.team.id });
    const created = await act(who.ming, made.team.id, "create", {
      name: "地图队",
      recruiting: "缺一个前端",
    });
    const teamId = created.data.my_team_id;
    expect((await ask(who.hong, "teams", { joinable_only: true })).teams).toMatchObject([
      { id: teamId, name: "地图队", joinable: true, mine: false, applied: false },
    ]);
    await act(who.hong, made.team.id, "apply", { team_id: teamId, note: "会前端，想加入" });

    // 自己有队伍的人也看得到别的队伍在招人；要先退出这件事单独说明
    const other = await act(who.lan, made.team.id, "create", { name: "声音队", recruiting: "" });
    const seen = await ask(who.ming, "teams", { joinable_only: true });
    expect(seen.teams.map((team: any) => team.name)).toEqual(["声音队"]);
    expect(seen.note).toContain("得先退出");
    await act(who.lan, made.team.id, "leave", { team_id: other.data.my_team_id });

    // 队长和主办方在页面上看得到申请，助手拿不到
    for (const user of [who.ming, who.host]) {
      expect(JSON.stringify(await ask(user, "teams"))).not.toContain("会前端，想加入");
    }
    expect((await ask(who.hong, "mine")).applied_teams).toEqual(["地图队"]);

    await act(who.ming, made.team.id, "accept", { team_id: teamId, user_id: who.hong });
    await act(who.hong, made.board.id, "submit", {
      title: "离线地图",
      summary: "没有网也能用",
      url: "https://example.com/map",
    });
    expect((await ask(who.lan, "teams", { joinable_only: true })).teams).toEqual([]);
    expect((await ask(who.lan, "projects", { text: "地图" })).projects).toMatchObject([
      {
        title: "离线地图",
        by: "地图队",
        mine: false,
        members: [{ name: "小明" }, { name: "小红" }],
      },
    ]);
    expect(await ask(who.ming, "mine")).toMatchObject({
      teams: [{ name: "地图队", recruiting: "缺一个前端", size: 2, max_size: 2 }],
      projects: [{ title: "离线地图" }],
      favorites: ["评审说明"],
    });
    expect(await ask(who.lan, "person", { id: who.hong })).toMatchObject({
      teams: [{ name: "地图队", leader: false, size: 2 }],
      projects: [{ title: "离线地图", made_by: 2, team_name: "地图队" }],
      results: [],
    });
    expect((await ask(who.hong, "person", { id: who.lan })).note).toContain("还没有公开的记录");
  });

  it("名次公布之前，主办方自己问也拿不到", async () => {
    await open("contest", undefined, { entries: made.board.id });
    const current = made.contest;
    const criterion = current.config.criteria[0].id;
    await call(who.host, "PATCH", `${base()}/${current.id}`, {
      version: current.version,
      config: { ...current.config, judges: [who.lan] },
    });
    const [entry] = current.data.entries;
    await act(who.lan, current.id, "score", { entry_id: entry.id, scores: { [criterion]: 7 } });
    for (const user of [who.host, who.lan, who.ming]) {
      const [contest] = (await ask(user, "contest")).contests;
      expect(contest).toMatchObject({ results: null, entry_count: 1, open: true });
      expect((await ask(user, "person", { id: who.ming })).results).toEqual([]);
    }
    await act(who.host, current.id, "publish", {});
    const [contest] = (await ask(who.hong, "contest")).contests;
    expect(contest).toMatchObject({ open: false, results: [{ title: "离线地图", rank: 1 }] });
    // 只给名次和票数，不给分数
    expect(contest.results[0]).not.toHaveProperty("score");
    expect((await ask(who.hong, "person", { id: who.ming })).results).toMatchObject([{ rank: 1 }]);
  });

  it("打卡、抽奖和签到：口令、名单和别人的进度都不给", async () => {
    const booth = randomUUID();
    const task = { id: booth, title: "逛展台", description: "", verify: "code" };
    await open("tasks", { closes_at: null, tasks: [task] });
    await open("checkin");
    await act(who.host, made.checkin.id, "mark", { user_id: who.lan, present: true });
    await act(who.host, made.tasks.id, "mark", { user_id: who.lan, task_id: booth, done: true });
    const prize = { id: randomUUID(), name: "周边", count: 1 };
    await open("lottery", { min_tasks: 1, prizes: [prize] }, { completions: made.tasks.id });
    await act(who.host, made.lottery.id, "draw", { prize_id: prize.id });

    const code = made.tasks.data.codes[booth];
    expect(code).toBeTruthy();
    for (const tool of ACTIVITY_TOOLS) {
      const name = tool.name.slice("activity.".length);
      const seen = JSON.stringify(
        await ask(who.host, name, name === "person" ? { id: who.lan } : {}),
      );
      expect(seen).not.toContain(code);
      expect(seen).not.toContain("present");
    }
    expect(await ask(who.ming, "games")).toMatchObject({
      tasks: [{ title: "逛展台", done: false }],
      lotteries: [{ eligible: false, prizes: [{ name: "周边", winners: ["小兰"] }] }],
    });
    // 签到和任务进度只有本人能问到；中奖是公开的
    expect(await ask(who.lan, "mine")).toMatchObject({
      checkins: [{ at: "3月19日（周五）上午10:10" }],
      tasks: [{ done: 1, total: 1 }],
    });
    const trace = await ask(who.ming, "person", { id: who.lan });
    expect(trace).toMatchObject({ prizes: ["周边"], teams: [], projects: [] });
    expect(JSON.stringify(trace)).not.toMatch(/签到|逛展台/);
  });

  it("主办方信息：名单不公开时不给负责人的名字", async () => {
    expect(await ask(who.ming, "organizer")).toMatchObject({
      people: [{ id: who.host, name: "主办" }],
    });
    await db.update(table).set({ peopleVisibility: "organizer" });
    const hidden = await ask(who.ming, "organizer");
    expect(hidden.people).toEqual([]);
    expect(hidden.note).toContain("不对参与者公开");
    expect((await ask(who.host, "organizer")).people).toHaveLength(1);
  });

  it("公告里的联系方式不进模型，编号和时间不受影响", async () => {
    await db.update(table).set({ announcement: "有事打 13800138000", peopleVisibility: "members" });
    const info = await ask(who.ming, "organizer");
    expect(info.announcement).toBe("有事打 [手机号]");
    expect(info.people[0].id).toBe(who.host);
    expect((await ask(who.ming, "schedule")).items[0].starts_at).toBe("3月19日（周五）上午9:00");
  });

  it("给推荐用的范围和项目", async () => {
    const api = createActivityApi(db);
    expect(await api.pool({ event_id: eventId, scope: "checked_in" })).toEqual({ ids: [who.lan] });
    const free = (await api.pool({ event_id: eventId, scope: "no_team" })).ids!;
    expect(free).toContain(who.lan);
    expect(free).not.toContain(who.ming);
    expect(free).not.toContain(who.hong);
    expect((await api.projects({ event_id: eventId })).items).toMatchObject([
      { title: "离线地图", summary: "没有网也能用", team_name: "地图队" },
    ]);
  });
});
