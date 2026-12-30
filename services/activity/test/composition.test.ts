import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ACTIVITY_ROLE, roleStatements } from "@jiaoji/db/roles";
import { ACTIVITY_INTERNAL, ACTIVITY_PUBLICATION, ActivityFeedback } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { activityFeedback, feedbackTotals } from "../src/db";
import { permitted as canCall, type ServiceName } from "@jiaoji/service-kit";
import { expireFeedback } from "../src/public";
import { eraseActivityData, removeEventActivities } from "../src/public";
import { composition } from "./fixtures/composition";
import { end, liked, limit } from "./fixtures/evaluation";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  for (const sql of roleStatements) await memory.pg.exec(sql);
  await memory.pg.exec(`SET ROLE ${ACTIVITY_ROLE}`);
}, 60_000);
afterAll(async () => memory?.pg.close());

const details = (id: string) =>
  db.select().from(activityFeedback).where(eq(activityFeedback.eventId, id));
const totals = (id: string) =>
  db.select().from(feedbackTotals).where(eq(feedbackTotals.eventId, id));

const owners = {
  applyPreset: null,
  presetStatus: null,
  copyConfiguration: null,
  creationSource: "agent",
  automationAccess: "agent",
  enabledKinds: "agent",
  attendance: "match",
  publicationTargets: "match",
  cards: "match",
  teamContext: "match",
  pool: "match",
  projects: "match",
  notificationTarget: null,
  home: "api",
  report: "api",
} satisfies Record<
  keyof typeof ACTIVITY_INTERNAL | keyof typeof ACTIVITY_PUBLICATION,
  string | null
>;

it("每个内部方法仅对指定服务开放，其他服务即使有本服务的调用资格也被拒绝", async () => {
  const { call, callers } = composition(db);
  expect(Object.keys(owners).sort()).toEqual(
    Object.keys({ ...ACTIVITY_INTERNAL, ...ACTIVITY_PUBLICATION }).sort(),
  );
  for (const [method, owner] of Object.entries(owners)) {
    expect(
      Object.keys(callers).filter((caller) => canCall("activity", caller as ServiceName, method)),
    ).toEqual(owner ? [owner] : []);
    for (const caller of Object.keys(callers)) {
      const response = await call(caller, method);
      const permitted = caller === owner;
      expect(response.status, caller + " / " + method).toBe(permitted ? 400 : 401);
    }
  }
  expect((await call("api", "unknown")).status).toBe(401);
});

it("首页不问画像，仅找人能取本次发布候选，复盘不把签到集合交给首页或助手", async () => {
  const room = composition(db);
  const input = { event_id: room.id, user_id: room.guests[0]! };
  room.now.setTime(end - 1000);
  const row = await room.service.create(room.host, room.id, { kind: "checkin" });
  const enabled = await room.call("agent", "enabledKinds", { event_id: room.id });
  expect(await enabled.json()).toEqual({ kinds: ["checkin"] });
  const home = await room.call("api", "home", input);
  expect(home.status).toBe(200);
  expect(await home.json()).toMatchObject({ modules: [{ kind: "checkin", actions: ["scan"] }] });
  const candidates = await room.call("match", "publicationTargets", input);
  const published = [{ user_id: input.user_id, admission_id: room.people.get(input.user_id) }];
  expect(await candidates.json()).toEqual({ targets: published });
  expect((await room.call("api", "home", { ...input, published })).status).toBe(400);
  expect((await room.call("api", "attendance", input)).status).toBe(401);
  expect((await room.call("match", "cards", input)).status).toBe(422);
  const cards = await room.call("match", "cards", { ...input, published });
  expect(cards.status).toBe(200);
  expect(await cards.json()).toMatchObject({ items: [] });
  await room.service.act(room.host, room.id, row.id, {
    action: "mark",
    request_id: randomUUID(),
    input: { user_id: input.user_id, present: true },
  });
  const result = await room.call("match", "attendance", { event_id: room.id });
  expect(await result.json()).toEqual({ enabled: true, user_ids: [input.user_id] });
  expect((await room.call("agent", "attendance", { event_id: room.id })).status).toBe(401);
});

it("正式活动路由可交本人评价，主办方报表仅追加匿名汇总，不新增明细导出", async () => {
  const room = composition(db);
  const user = room.guests[0]!;
  const response = await room.feedback(user, liked);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(ActivityFeedback.parse(await (await room.feedback(user)).json())).toEqual({
    ...liked,
    version: 1,
    state: "open",
  });
  expect((await room.feedback(room.host, liked)).status).toBe(403);
  expect((await room.feedback("")).status).toBe(401);
  const report = await room.call("api", "report", { event_id: room.id, user_id: room.admin });
  expect(report.status).toBe(200);
  expect(await report.json()).toEqual({
    sections: [{ title: "活动评价", metrics: [{ label: "分档人数", value: "少于 5" }] }],
    tables: [],
  });
  room.people.delete(room.admin);
  expect(
    (await room.call("api", "report", { event_id: room.id, user_id: room.admin })).status,
  ).toBe(422);
});

it("账号注销删除个人评价保留匿名汇总，销场连汇总一起删除，均可重复执行", async () => {
  const first = composition(db),
    second = composition(db);
  for (const room of [first, second]) await room.mine(room.guests[0]!, liked);
  await first.mine(first.guests[1]!, liked);
  for (let retry = 0; retry < 2; retry++) {
    await db.transaction((tx) => eraseActivityData(tx, first.guests[0]!));
    expect(await details(first.id)).toMatchObject([{ userId: first.guests[1] }]);
    expect(await totals(first.id)).toMatchObject([{ again: 2 }]);
  }
  for (let retry = 0; retry < 2; retry++) {
    await db.transaction((tx) => removeEventActivities(tx, first.id));
    expect(await details(first.id)).toEqual([]);
    expect(await totals(first.id)).toEqual([]);
  }
  expect(await details(second.id)).toHaveLength(1);
  expect(await totals(second.id)).toMatchObject([{ again: 1 }]);
});

it("定期清理工作取服务时钟和最新结束时间，刚满 30 天才删个人答卷", async () => {
  const room = composition(db);
  await room.mine(room.guests[0]!, liked);
  const sweep = () => expireFeedback(room.runtime);
  room.now.setTime(limit - 1);
  expect(await sweep()).toBe(0);
  room.now.setTime(limit);
  expect(await sweep()).toBe(1);
  expect(await sweep()).toBe(0);
  expect(await details(room.id)).toHaveLength(0);
  expect(await totals(room.id)).toMatchObject([{ again: 1 }]);
});

it("组队入口只取已发布本人所在队的缺口，关闭板块后推荐与助手都不再使用", async () => {
  const room = composition(db);
  const user_id = room.guests[0]!;
  room.now.setTime(end - 1000);
  const row = await room.service.create(room.host, room.id, { kind: "team" });
  const result = await room.service.act(user_id, room.id, row.id, {
    action: "create",
    request_id: randomUUID(),
    input: { name: "折纸小组", recruiting: "需要道具师", gaps: ["道具"] },
  });
  if (result.kind !== "team") throw Error("未能建队");
  const input = {
    event_id: room.id,
    user_id,
    team_id: result.data.my_team_id,
    activity_id: row.id,
  };
  expect((await room.call("match", "teamContext", input)).status).toBe(422);
  const published = [{ user_id, admission_id: room.people.get(user_id) }];
  const response = await room.call("match", "teamContext", { ...input, published });
  expect(response.status).toBe(200);
  const { team } = ACTIVITY_INTERNAL.teamContext.output.parse(await response.json());
  expect(team.gaps).toEqual(["道具"]);
  expect(team).not.toHaveProperty("members");
  await room.service.update(room.host, room.id, row.id, { version: row.version, open: false });
  const stale = await room.call("match", "teamContext", {
    ...input,
    published,
    source_version: team.source_version,
  });
  expect(stale.status).toBe(422);
  const enabled = await room.call("agent", "enabledKinds", { event_id: room.id });
  expect(await enabled.json()).toEqual({ kinds: [] });
});

it("模板和通知改为同组调用，签到导出保留对应入场键，评价仅附加受保护的汇总", async () => {
  const room = composition(db);
  const input = { event_id: room.id, user_id: room.host };
  const applied = await room.api.applyPreset({ ...input, template_id: "forum" });
  const { activities } = ACTIVITY_INTERNAL.applyPreset.output.parse(applied);
  const board = activities.find((item) => item.kind === "checkin")!;
  const guest = room.guests[0]!;
  await room.service.act(room.host, room.id, board.id, {
    action: "mark",
    request_id: randomUUID(),
    input: { user_id: guest, present: true },
  });
  expect((await room.feedback(guest, liked)).status).toBe(200);
  const response = await room.call("api", "report", input);
  expect(response.status).toBe(200);
  const report = ACTIVITY_INTERNAL.report.output.parse(await response.json());
  expect(report.sections.at(-1)).toMatchObject({ title: "活动评价" });
  expect(report.tables.map((table) => table.name)).toEqual(["签到"]);
  const table = report.tables[0]!;
  expect(table.admission_ids![0]).toBe(room.people.get(guest));
  expect(table.rows[0]?.at(-1)).toBe("已签到");
  expect(JSON.stringify(table.rows)).not.toContain(room.people.get(guest));
  const lookup = await room.api.notificationTarget({
    ...input,
    kind: "report_result",
    target_id: randomUUID(),
    version: 2,
  });
  expect(lookup).toEqual({ available: false });
});
