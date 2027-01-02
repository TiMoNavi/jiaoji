/* eslint-disable @typescript-eslint/no-explicit-any -- 测试里直接读 JSON 响应 */
import { eraseEventContent } from "@jiaoji/event/public";
import { activities, activityActions } from "@jiaoji/activity/db";
import { eraseActivityData } from "@jiaoji/activity/public";
import { users } from "@jiaoji/identity/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createApp } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createActivityModule } from "./support/local/activity";
import { createEventModule } from "./support/local/events";

const origin = "https://jiaoji.test";

describe("活动功能模块：日程和签到", { timeout: 30_000 }, () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;
  let app: ReturnType<typeof createApp>["app"];
  let now = new Date("2027-03-19T10:00:00+08:00");
  let host: string;
  let ming: string;
  let outsider: string;
  let eventId: string;

  const call = (userId: string, method: string, path: string, body?: unknown) =>
    app.request(`${origin}/api${path}`, {
      method,
      headers: { Origin: origin, "Content-Type": "application/json", "X-Test-User": userId },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const ok = async (response: Response | Promise<Response>) => {
    const res = await response;
    const data = res.status === 204 ? null : ((await res.json()) as any);
    expect(res.ok, JSON.stringify(data)).toBe(true);
    return data;
  };
  const base = () => `/events/${eventId}/activities`;
  const act = (
    userId: string,
    id: string,
    action: string,
    input: unknown,
    request = randomUUID(),
  ) => call(userId, "POST", `${base()}/${id}/actions`, { action, input, request_id: request });

  async function user(name: string) {
    const id = randomUUID();
    await db.insert(users).values({ id, displayName: name, handle: `u${id.slice(0, 8)}` });
    return id;
  }

  const session = {
    id: randomUUID(),
    title: "开幕式",
    starts_at: "2027-03-19T10:00:00+08:00",
    ends_at: "2027-03-19T10:30:00+08:00",
    track: "主会场",
    location: "一楼",
    speaker: "",
    description: "",
  };

  beforeAll(async () => {
    testDb = await createTestDb();
    db = testDb.db as unknown as Db;
    const events = createEventModule(db, async (r) => r.headers.get("X-Test-User"), origin, {
      clock: () => now,
    });
    const activity = createActivityModule(db, async (r) => r.headers.get("X-Test-User"), origin, {
      clock: () => now,
    });
    app = createApp([events.register, activity.register]).app;
    [host, ming, outsider] = [await user("主办"), await user("小明"), await user("路人")];
    const event = await ok(
      call(host, "POST", "/events", {
        title: "春季黑客松",
        description: "两天做出原型",
        starts_at: "2027-03-19T09:00:00+08:00",
        ends_at: "2027-03-20T18:00:00+08:00",
        location: "杭州",
      }),
    );
    eventId = event.id;
    const published = await ok(call(host, "POST", `/events/${eventId}/publish`));
    await ok(call(ming, "POST", `/invites/${published.code}/join`));
  }, 60_000);
  afterAll(async () => testDb?.pg.close());

  it("只有主办方能开板块，只有本场的人能看", async () => {
    expect((await call(ming, "POST", base(), { kind: "schedule" })).status).toBe(403);
    expect((await call(outsider, "GET", base())).status).toBe(404);
    expect((await ok(call(ming, "GET", base()))).items).toEqual([]);
  });

  it("日程：主办方排环节，成员收藏，旧版本的修改被拒绝", async () => {
    const created = await ok(call(host, "POST", base(), { kind: "schedule" }));
    const saved = await ok(
      call(host, "PATCH", `${base()}/${created.id}`, {
        version: created.version,
        config: { items: [session] },
      }),
    );
    expect(saved.config.items).toHaveLength(1);
    const stale = await call(host, "PATCH", `${base()}/${created.id}`, {
      version: created.version,
      title: "另一个人改的",
    });
    expect(stale.status).toBe(409);
    const mine = await ok(act(ming, created.id, "favorite", { item_id: session.id, on: true }));
    expect(mine.data.favorites).toEqual([session.id]);
    expect((await ok(call(host, "GET", base()))).items[0].data.favorites).toEqual([]);
  });

  it("签到：扫现场的码；过期的码不行；主办方能补签和撤销", async () => {
    const created = await ok(call(host, "POST", base(), { kind: "checkin" }));
    expect((await call(ming, "GET", `${base()}/${created.id}/code`)).status).toBe(403);
    const { token } = await ok(call(host, "GET", `${base()}/${created.id}/code`));
    expect((await act(ming, created.id, "scan", { token: "wrong" })).status).toBe(422);

    now = new Date(now.getTime() + 10 * 60_000);
    expect((await act(ming, created.id, "scan", { token })).status).toBe(422);

    const fresh = await ok(call(host, "GET", `${base()}/${created.id}/code`));
    const request = randomUUID();
    const done = await ok(act(ming, created.id, "scan", { token: fresh.token }, request));
    expect(done.data.checked_in_at).toBe(now.toISOString());
    expect(done.data.present).toBeUndefined();
    expect(JSON.stringify(done)).not.toContain("secret");
    await ok(act(ming, created.id, "scan", { token: fresh.token }, request));

    const view = async () =>
      (await ok(call(host, "GET", base()))).items.find((i: any) => i.id === created.id).data;
    expect(await view()).toMatchObject({ expected: 1, present: [{ user_id: ming, by: "scan" }] });
    expect((await act(ming, created.id, "mark", { user_id: ming, present: false })).status).toBe(
      403,
    );
    await ok(act(host, created.id, "mark", { user_id: ming, present: false }));
    expect((await view()).present).toEqual([]);
    expect((await act(host, created.id, "mark", { user_id: outsider, present: true })).status).toBe(
      404,
    );
    await ok(act(host, created.id, "mark", { user_id: ming, present: true }));
  });

  it("分场签到接在日程上：接着的时候删不掉环节和日程", async () => {
    const { items } = await ok(call(host, "GET", base()));
    const schedule = items.find((i: any) => i.kind === "schedule");
    const bad = await call(host, "POST", base(), {
      kind: "checkin",
      config: { item_id: session.id },
    });
    expect(bad.status).toBe(422);
    const linked = await ok(
      call(host, "POST", base(), {
        kind: "checkin",
        title: "开幕式签到",
        config: { item_id: session.id },
        links: { sessions: schedule.id },
      }),
    );
    const emptied = await call(host, "PATCH", `${base()}/${schedule.id}`, {
      version: schedule.version,
      config: { items: [] },
    });
    expect(emptied.status).toBe(422);
    expect((await call(host, "DELETE", `${base()}/${schedule.id}`)).status).toBe(409);
    await ok(call(host, "DELETE", `${base()}/${linked.id}`));
    await ok(call(host, "DELETE", `${base()}/${schedule.id}`));
  });

  it("组队和项目看板：申请、队长同意、按队伍提交，各自的规则", async () => {
    const hong = await user("小红");
    const event = await ok(call(host, "GET", `/events/${eventId}`));
    await ok(call(hong, "POST", `/invites/${event.code}/join`));

    const teams = await ok(
      call(host, "POST", base(), { kind: "team", config: { max_size: 2, closes_at: null } }),
    );
    const projects = await ok(
      call(host, "POST", base(), { kind: "board", links: { teams: teams.id } }),
    );
    const project = { title: "离线地图", summary: "两天的原型", url: "https://example.com/map" };
    expect((await act(ming, projects.id, "submit", project)).status).toBe(409);
    expect(
      (await act(ming, teams.id, "create", { name: "地图队", recruiting: "加微信 abc12345" }))
        .status,
    ).toBe(422);

    const made = await ok(
      act(ming, teams.id, "create", { name: "地图队", recruiting: "缺一个前端" }),
    );
    const teamId = made.data.my_team_id;
    const applied = await ok(act(hong, teams.id, "apply", { team_id: teamId, note: "会前端" }));
    expect(applied.data.applied).toEqual([teamId]);
    expect(applied.data.teams[0].applicants).toBeUndefined();
    expect((await act(hong, teams.id, "accept", { team_id: teamId, user_id: hong })).status).toBe(
      403,
    );
    const accepted = await ok(act(ming, teams.id, "accept", { team_id: teamId, user_id: hong }));
    expect(accepted.data.teams[0].members.map((m: any) => m.display_name)).toEqual([
      "小明",
      "小红",
    ]);

    expect(
      (await act(hong, projects.id, "submit", { ...project, url: "javascript:alert(1)" })).status,
    ).toBe(422);
    await ok(act(ming, projects.id, "submit", project));
    const edited = await ok(act(hong, projects.id, "submit", { ...project, title: "离线地图 2" }));
    expect(edited.data.entries).toHaveLength(1);
    expect(edited.data.entries[0]).toMatchObject({ title: "离线地图 2", by: "地图队", mine: true });

    // 接着看板的组队板块删不掉；已经有项目的看板不能换成按个人提交
    expect((await call(host, "DELETE", `${base()}/${teams.id}`)).status).toBe(409);
    expect(
      (
        await call(host, "PATCH", `${base()}/${projects.id}`, {
          version: projects.version,
          links: {},
        })
      ).status,
    ).toBe(409);

    // 队长退出由下一位接任；注销后名字从队伍和项目里消失
    const left = await ok(act(ming, teams.id, "leave", { team_id: teamId }));
    expect(left.data.teams[0].leader_id).toBe(hong);
    await eraseActivityData(db, hong);
    await eraseEventContent(db, null, hong);
    const after = await ok(call(host, "GET", base()));
    expect(after.items.find((i: any) => i.id === teams.id).data.teams).toEqual([]);
    expect(JSON.stringify(after.items)).not.toContain(hong);
  });

  it("比赛：评委打分、观众投票，公布前成员看不到汇总", async () => {
    const event = await ok(call(host, "GET", `/events/${eventId}`));
    const [judge, lan, fei] = [await user("评委"), await user("小兰"), await user("小飞")];
    for (const id of [judge, lan, fei]) await ok(call(id, "POST", `/invites/${event.code}/join`));
    const projects = await ok(call(host, "POST", base(), { kind: "board", title: "作品" }));
    for (const [owner, title] of [
      [lan, "甲项目"],
      [fei, "乙项目"],
    ] as const) {
      await ok(act(owner, projects.id, "submit", { title, summary: "", url: "" }));
    }
    const created = await ok(
      call(host, "POST", base(), { kind: "contest", links: { entries: projects.id } }),
    );
    const criterion = created.config.criteria[0].id;
    const config = { ...created.config, judges: [judge, lan], audience_votes: 1 };
    const saved = await ok(
      call(host, "PATCH", `${base()}/${created.id}`, { version: created.version, config }),
    );
    const [first, second] = saved.data.entries;
    const give = (who: string, entry: string, points: number) =>
      act(who, created.id, "score", { entry_id: entry, scores: { [criterion]: points } });

    expect((await give(ming, first.id, 8)).status).toBe(403);
    expect((await give(lan, first.id, 8)).status).toBe(403);
    expect((await give(judge, first.id, 11)).status).toBe(422);
    await ok(give(judge, first.id, 6));
    await ok(give(judge, second.id, 9));
    await ok(give(lan, second.id, 8));

    await ok(act(ming, created.id, "vote", { entry_id: first.id, on: true }));
    expect((await act(ming, created.id, "vote", { entry_id: second.id, on: true })).status).toBe(
      409,
    );

    const mine = async (who: string) =>
      (await ok(call(who, "GET", base()))).items.find((i: any) => i.id === created.id).data;
    expect((await mine(ming)).results).toBeNull();
    expect((await mine(judge)).results).toBeNull();
    expect((await mine(judge)).my_scores[second.id]).toEqual({ [criterion]: 9 });
    expect((await mine(host)).results).toHaveLength(2);

    // 有人打过分之后，评分项不能改
    const changed = await call(host, "PATCH", `${base()}/${created.id}`, {
      version: saved.version,
      config: { ...config, criteria: [{ ...config.criteria[0], max: 100 }] },
    });
    expect(changed.status).toBe(409);

    expect((await act(ming, created.id, "publish", {})).status).toBe(403);
    await ok(act(host, created.id, "publish", {}));
    expect((await mine(ming)).results).toMatchObject([
      { title: second.title, rank: 1, score: 8.5, judged_by: 2, votes: 0 },
      { title: first.title, rank: 2, score: 6, judged_by: 1, votes: 1 },
    ]);
    expect((await give(judge, first.id, 10)).status).toBe(409);

    await eraseActivityData(db, judge);
    await eraseEventContent(db, null, judge);
    const after = await ok(call(host, "GET", base()));
    expect(JSON.stringify(after.items)).not.toContain(judge);
  });

  it("打卡任务和抽奖：口令完成、按资格抽、作废后重抽", async () => {
    const event = await ok(call(host, "GET", `/events/${eventId}`));
    const [lan, fei] = [await user("打卡小兰"), await user("打卡小飞")];
    for (const id of [lan, fei]) await ok(call(id, "POST", `/invites/${event.code}/join`));
    const [booth, self] = [
      "00000000-0000-4000-8000-00000000000a",
      "00000000-0000-4000-8000-00000000000b",
    ];
    const made = await ok(call(host, "POST", base(), { kind: "tasks" }));
    const config = {
      closes_at: null,
      tasks: [
        { id: booth, title: "逛展台", description: "", verify: "code" },
        { id: self, title: "认识一个人", description: "", verify: "self" },
      ],
    };
    const saved = await ok(
      call(host, "PATCH", `${base()}/${made.id}`, { version: made.version, config }),
    );
    const code = saved.data.codes[booth];
    expect(code).toMatch(/^[A-Z2-9]{6}$/);

    const mine = async (who: string, id: string) =>
      (await ok(call(who, "GET", base()))).items.find((i: any) => i.id === id);
    expect(JSON.stringify(await mine(lan, made.id))).not.toContain(code);
    expect((await act(lan, made.id, "complete", { task_id: booth, code: "000000" })).status).toBe(
      422,
    );
    await ok(act(lan, made.id, "complete", { task_id: booth, code: code.toLowerCase() }));
    await ok(act(lan, made.id, "complete", { task_id: self }));
    await ok(act(fei, made.id, "complete", { task_id: self }));

    const raffle = await ok(
      call(host, "POST", base(), { kind: "lottery", links: { completions: made.id } }),
    );
    const prize = "00000000-0000-4000-8000-00000000000c";
    await ok(
      call(host, "PATCH", `${base()}/${raffle.id}`, {
        version: raffle.version,
        config: { min_tasks: 2, prizes: [{ id: prize, name: "周边", count: 2 }] },
      }),
    );
    expect((await mine(lan, raffle.id)).data.eligible).toBe(true);
    expect((await mine(fei, raffle.id)).data.eligible).toBe(false);
    expect((await act(lan, raffle.id, "draw", { prize_id: prize })).status).toBe(403);
    // 只有小兰够资格，名额有 2 个也只能抽出她
    const drawn = await ok(act(host, raffle.id, "draw", { prize_id: prize }));
    expect(drawn.data.winners).toMatchObject([{ user_id: lan }]);
    expect((await act(host, raffle.id, "draw", { prize_id: prize })).status).toBe(409);

    await ok(act(host, made.id, "mark", { user_id: fei, task_id: booth, done: true }));
    await ok(act(host, raffle.id, "void", { user_id: lan }));
    const again = await ok(act(host, raffle.id, "draw", { prize_id: prize }));
    expect(again.data.winners).toMatchObject([{ user_id: fei }]);

    await eraseActivityData(db, fei);
    await eraseEventContent(db, null, fei);
    const after = await ok(call(host, "GET", base()));
    expect(JSON.stringify(after.items)).not.toContain(fei);
  });

  it("关闭签到后不能取新码或用旧码扫码，注销时清理本人的记录", async () => {
    const { items } = await ok(call(host, "GET", base()));
    const checkin = items.find((item: { kind: string }) => item.kind === "checkin");
    const path = `${base()}/${checkin.id}`;
    const { token } = await ok(call(host, "GET", `${path}/code`));
    await ok(call(host, "PATCH", path, { version: checkin.version, open: false }));
    expect((await call(host, "GET", `${path}/code`)).status).toBe(409);
    expect((await act(ming, checkin.id, "scan", { token })).status).toBe(409);

    await eraseActivityData(db, ming);
    await eraseEventContent(db, null, ming);
    const stored = JSON.stringify([
      await db.select().from(activities),
      await db.select().from(activityActions),
    ]);
    expect(stored).not.toContain(ming);
  });
});
