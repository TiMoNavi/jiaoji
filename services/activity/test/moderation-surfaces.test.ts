import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { activities, contentReports } from "../src/db";
import type { ContestState } from "../src/contest";
import { canOpenReportNotification } from "../src/moderation/notifications";
import { canOpenTeamNotification } from "../src/team/notifications";
import { createActivityReader } from "../src/read";
import { eraseActivityData, removeEventActivities } from "../src/service";
import {
  decision,
  makeProject,
  makeTeam,
  moderationRoom,
  project,
  recruitment,
  report,
  type Room,
} from "./fixtures/moderation";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

async function hide(room: Room, target: Awaited<ReturnType<typeof makeTeam>>) {
  const report = await room.submit(room.reporter, target);
  return room.decide(room.admin, report.id, decision("hide"));
}

async function tool(room: Room, userId: string, name: string, input: unknown = {}) {
  const current = room.tools.find((item) => item.auditName === "activity." + name);
  if (!current) throw Error("未找到工具");
  const answer = await current.run({ userId, conversationId: randomUUID(), turn: 1 }, input, {
    emitUi: async () => randomUUID(),
  });
  expect(answer).not.toHaveProperty("error");
  return answer;
}

async function published(room: Room, board: string, entry: string) {
  const contest = await room.create("contest", { entries: board });
  if (contest.kind !== "contest") throw Error("缺少比赛配置");
  await room.service.update(room.host, room.id, contest.id, {
    version: contest.version,
    config: { ...contest.config, judges: [room.staff] },
  });
  await room.act(room.staff, contest.id, "score", {
    entry_id: entry,
    scores: { [contest.config.criteria[0]!.id]: 8 },
  });
  await room.act(room.other, contest.id, "vote", { entry_id: entry, on: true });
  const result = await room.act(room.host, contest.id, "publish");
  if (result.kind !== "contest") throw Error("缺少比赛");
  expect(result.data.results?.[0]).toMatchObject({
    title: project.title,
    votes: 1,
    rank: 1,
    score: 8,
    judged_by: 1,
  });
  return contest.id;
}

it("撤下内容和注销清理也提醒管理页重读，不夹带人员或原文", async () => {
  const room = moderationRoom(db);
  const target = await makeTeam(room);
  const updates = async () => {
    const rows = await db.select().from(outbox).where(eq(outbox.key, room.id));
    return rows
      .filter((row) => row.topic === "activity.instance.changed")
      .map((row) => row.payload);
  };
  const change = { event_id: room.id, activity_id: target.activity_id };
  const before = await updates();
  await hide(room, target);
  expect(await updates()).toEqual([...before, change]);
  await db.transaction((tx) => eraseActivityData(tx, room.leader));
  expect(await updates()).toEqual([...before, change, change]);
});

async function openApplication(room: Room) {
  const [request] = await room.messages();
  const lookup = {
    event_id: room.id,
    kind: "team_request" as const,
    target_id: request!.target_id,
    version: 1,
    user_id: room.leader,
  };
  expect(await canOpenTeamNotification(db, room.signups, lookup)).toBe(true);
  return lookup;
}

it("撤下招募后不再展示原队伍、申请和跳转，只为队员保留退出通道", async () => {
  const room = moderationRoom(db);
  const target = await makeTeam(room);
  const { activity_id: board, target_id: team_id } = target;
  await room.act(room.other, board, "apply", { team_id, note: "会手绘" });
  const lookup = await openApplication(room);
  await hide(room, target);
  expect(await canOpenTeamNotification(db, room.signups, lookup)).toBe(false);
  for (const user of [room.host, room.other, room.reporter]) {
    const item = await room.view(user, board);
    expect(item.data).toEqual({ teams: [], my_team_id: null, applied: [] });
  }
  const own = await room.view(room.leader, board);
  expect(own.data).toMatchObject({
    my_team_id: team_id,
    teams: [{ hidden: true, recruiting: "", gaps: [], recruitment_open: false }],
  });
  expect(JSON.stringify(own.data)).not.toContain(recruitment.name);
  await expect(room.act(room.other, board, "apply", { team_id, note: "" })).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(
    room.act(room.leader, board, "update", { team_id, name: "另起队名" }),
  ).rejects.toMatchObject({ code: "not_found" });
  expect(await tool(room, room.leader, "teams")).toMatchObject({ teams: [] });
  expect(await tool(room, room.leader, "mine")).toMatchObject({ teams: [] });
  expect(await tool(room, room.leader, "person", { id: room.leader })).toMatchObject({ teams: [] });
  const reader = createActivityReader(db, room.signups);
  expect(await reader.pool(room.id, "no_team")).not.toContain(room.leader);
  const left = await room.act(room.leader, board, "leave", { team_id });
  expect(await reader.pool(room.id, "no_team")).toContain(room.leader);
  expect(left.data).toMatchObject({ my_team_id: null, teams: [] });
});

it("关联项目保留，队伍名称同步从看板、比赛、统计与推荐来源撤下", async () => {
  const room = moderationRoom(db);
  const team = await makeTeam(room);
  const { input } = await makeProject(room, team.activity_id);
  const contest = await published(room, input.activity_id, input.target_id);
  expect(JSON.stringify(await room.view(room.host, contest))).toContain(recruitment.name);
  await hide(room, team);
  const projects = await createActivityReader(db, room.signups).projects(room.id);
  expect(projects).toMatchObject([{ title: project.title, team_name: null }]);
  const entry = await room.view(room.other, input.activity_id);
  expect(entry.data).toMatchObject({ entries: [{ title: project.title, team_id: null }] });
  const surfaces = [
    entry,
    await room.view(room.other, contest),
    await room.service.report(room.host, room.id),
    await tool(room, room.other, "projects"),
    await tool(room, room.other, "contest"),
  ];
  expect(JSON.stringify(surfaces)).not.toContain(recruitment.name);
});

it("撤下项目时隐藏正文，固定的名次与票数仍然保留", async () => {
  const room = moderationRoom(db);
  const { input, requestId } = await makeProject(room);
  const { activity_id: board, target_id: entry } = input;
  const contest = await published(room, board, entry);
  const reader = createActivityReader(db, room.signups);
  expect(await reader.projects(room.id)).toHaveLength(1);
  await hide(room, input);
  expect(await reader.projects(room.id)).toEqual([]);
  expect((await room.act(room.leader, board, "submit", project, requestId)).data).toMatchObject({
    entries: [],
  });
  const placed = await room.view(room.other, contest);
  expect(placed.data).toMatchObject({
    entries: [],
    my_votes: [],
    results: [{ title: "已撤下项目", by: "已撤下", votes: 1, rank: 1, score: 8, judged_by: 1 }],
  });
  const surfaces = [
    placed,
    await room.service.report(room.host, room.id),
    await tool(room, room.leader, "contest"),
    await tool(room, room.leader, "projects"),
    await tool(room, room.leader, "mine"),
    await tool(room, room.other, "person", { id: room.leader }),
  ];
  for (const value of Object.values(project)) expect(JSON.stringify(surfaces)).not.toContain(value);
});

it("尚未公布的比赛剔除项目，旧请求和投票不能恢复内容", async () => {
  const room = moderationRoom(db);
  const { input } = await makeProject(room);
  const contest = await room.create("contest", { entries: input.activity_id });
  if (contest.kind !== "contest") throw Error("缺少比赛配置");
  await room.service.update(room.host, room.id, contest.id, {
    version: contest.version,
    config: { ...contest.config, scoring: "audience" },
  });
  const vote = { entry_id: input.target_id, on: true };
  await room.act(room.other, contest.id, "vote", vote);
  await hide(room, input);
  expect((await room.view(room.host, contest.id)).data).toMatchObject({ entries: [], results: [] });
  await expect(room.act(room.other, contest.id, "vote", vote)).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(room.act(room.host, contest.id, "publish")).rejects.toMatchObject({
    code: "conflict",
  });
});

it("举报通知只允许仍在场的原举报人读当前结果，删号不会恢复内容", async () => {
  const room = moderationRoom(db);
  const { input } = await makeProject(room);
  const record = await room.submit(room.reporter, input);
  const target = {
    event_id: room.id,
    user_id: room.reporter,
    target_id: record.id,
    kind: "report_result" as const,
    version: 2,
  };
  const opens = (overrides: Partial<typeof target> = {}) =>
    canOpenReportNotification(db, room.signups, { ...target, ...overrides });
  expect(await opens()).toBe(false);
  await room.decide(room.admin, record.id, decision("hide"));
  expect(await opens()).toBe(true);
  expect(await opens({ version: 1 })).toBe(false);
  expect(await opens({ user_id: room.host })).toBe(false);
  const admission = room.roles.get(room.reporter)!;
  room.roles.delete(room.reporter);
  expect(await opens()).toBe(false);
  room.roles.set(room.reporter, admission);
  await eraseActivityData(db, room.admin);
  const rows = () => db.select().from(contentReports).where(eq(contentReports.eventId, room.id));
  expect(await rows()).toMatchObject([{ status: "hidden", resolvedBy: null, decisionId: null }]);
  await eraseActivityData(db, room.reporter);
  expect(await rows()).toEqual([]);
  expect(await opens()).toBe(false);
  expect((await room.view(room.leader, input.activity_id)).data).toMatchObject({ entries: [] });
  await room.submit(room.other, await makeTeam(room));
  await removeEventActivities(db, room.id);
  expect(await rows()).toEqual([]);
});

it("已撤下招募不可通过旧操作入口审批、解散或探查，原队员能退出", async () => {
  const room = moderationRoom(db);
  const target = await makeTeam(room);
  const { activity_id: board, target_id: team_id } = target;
  await room.act(room.other, board, "apply", { team_id, note: "擅长插画" });
  await room.act(room.leader, board, "accept", { team_id, user_id: room.other });
  await room.act(room.staff, board, "apply", { team_id, note: "可以做文案" });
  await hide(room, target);
  await expect(
    room.act(room.leader, board, "accept", { team_id, user_id: room.staff }),
  ).rejects.toMatchObject({ code: "not_found" });
  await expect(room.act(room.leader, board, "disband", { team_id })).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(room.act(room.staff, board, "leave", { team_id })).rejects.toMatchObject({
    code: "not_found",
  });
  await room.act(room.leader, board, "leave", { team_id });
  expect((await room.view(room.other, board)).data).toMatchObject({
    my_team_id: team_id,
    teams: [{ leader_id: room.other, hidden: true }],
  });
  expect((await room.act(room.other, board, "leave", { team_id })).data).toMatchObject({
    my_team_id: null,
    teams: [],
  });
});

it.each(["missing", "null"])(
  "旧比赛快照没有队伍编号（%s）且原作品已撤回，隐去队名并保留成绩",
  async (mode) => {
    const room = moderationRoom(db);
    const team = await makeTeam(room);
    const { input } = await makeProject(room, team.activity_id);
    const contest = await published(room, input.activity_id, input.target_id);
    const [row] = await db
      .select({ state: activities.state })
      .from(activities)
      .where(eq(activities.id, contest));
    const state = row!.state as ContestState;
    if (mode === "missing") delete state.published!.results[0]!.team_id;
    else state.published!.results[0]!.team_id = null;
    await db.update(activities).set({ state }).where(eq(activities.id, contest));
    await room.act(room.leader, input.activity_id, "remove", { entry_id: input.target_id });
    await hide(room, team);
    const result = await room.view(room.host, contest);
    expect(result.data).toMatchObject({
      results: [{ title: project.title, by: "已撤下队伍", score: 8, rank: 1, votes: 1 }],
    });
    expect(JSON.stringify(await room.service.report(room.host, room.id))).not.toContain(
      recruitment.name,
    );
  },
);

it("撤下只作用于被举报项目，未被举报的同场项目和介绍仍可访问", async () => {
  const room = moderationRoom(db);
  const { input } = await makeProject(room);
  const otherProject = { ...project, title: "耳朵地图", summary: "记录城市声音", url: "" };
  await room.act(room.other, input.activity_id, "submit", otherProject);
  await hide(room, input);
  const result = await room.view(room.reporter, input.activity_id);
  expect(result.data).toMatchObject({ entries: [otherProject] });
  expect(JSON.stringify(result)).not.toContain(project.title);
});

it("撤下的原队员过了截止、关闭板块或活动结束后仍可退出，其他队伍和动作保持关闭", async () => {
  const room = moderationRoom(db);
  const target = await makeTeam(room);
  const { activity_id: board, target_id: team_id } = target;
  const otherTeam = await room.act(room.other, board, "create", {
    name: "陶土队",
    recruiting: "爱陶泥",
  });
  if (otherTeam.kind !== "team" || !otherTeam.data.my_team_id) throw Error("第二支队伍未创建");
  const otherId = otherTeam.data.my_team_id;
  await hide(room, target);
  await room.service.update(room.host, room.id, board, {
    version: 0,
    open: false,
    config: { max_size: 5, closes_at: "2030-05-01T00:00:00Z" },
  });
  room.now.setUTCFullYear(2031);
  await expect(room.act(room.other, board, "leave", { team_id: otherId })).rejects.toMatchObject({
    code: "conflict",
  });
  await expect(room.act(room.leader, board, "disband", { team_id })).rejects.toMatchObject({
    code: "conflict",
  });
  await expect(room.act(room.staff, board, "leave", { team_id })).rejects.toMatchObject({
    code: "conflict",
  });
  const left = await room.act(room.leader, board, "leave", { team_id });
  expect(left.data).toMatchObject({ my_team_id: null, teams: [{ id: otherId }] });
});

it("缺少有效活动或已失去原入场资格时，撤下队伍的退出也须拒绝", async () => {
  const room = moderationRoom(db);
  const target = await makeTeam(room);
  const { activity_id: board, target_id: team_id } = target;
  await hide(room, target);
  const leave = () => room.act(room.leader, board, "leave", { team_id });
  room.gates.length = 0;
  await expect(leave()).rejects.toMatchObject({ code: "not_found" });
  await room.send(room.reporter, "", 404);
  room.gates.push(room.gate);
  room.gate.status = "draft";
  await expect(leave()).rejects.toMatchObject({ code: "not_found" });
  room.gate.status = "published";
  room.roles.set(room.leader, randomUUID());
  await expect(leave()).rejects.toMatchObject({ code: "not_found" });
});

it("关板后普通操作不能凭旧请求号读板块，只有本人退出已撤下队伍能重试", async () => {
  const room = moderationRoom(db);
  const request = randomUUID();
  const { id } = await room.create("team");
  const create = () => room.act(room.leader, id, "create", recruitment, request);
  const created = await create();
  if (created.kind !== "team" || !created.data.my_team_id) throw Error("没有队伍");
  const team_id = created.data.my_team_id;
  await hide(room, report("team", id, team_id));
  await room.service.update(room.host, room.id, id, { version: 0, open: false });
  await expect(create()).rejects.toMatchObject({ code: "conflict" });
  const exitId = randomUUID();
  const leave = (who = room.leader, target = team_id) =>
    room.act(who, id, "leave", { team_id: target }, exitId);
  const left = await leave();
  expect(left.data).toMatchObject({ my_team_id: null });
  await expect(leave()).resolves.toMatchObject({ data: { my_team_id: null } });
  await expect(leave(room.staff)).rejects.toMatchObject({ code: "conflict" });
  await expect(leave(room.leader, randomUUID())).rejects.toMatchObject({ code: "conflict" });
  room.now.setUTCFullYear(2031);
  await expect(leave()).resolves.toMatchObject({ data: { my_team_id: null } });
  await expect(room.act(room.leader, id, "disband", { team_id }, exitId)).rejects.toMatchObject({
    code: "conflict",
  });
  room.roles.set(room.leader, randomUUID());
  await expect(leave()).rejects.toMatchObject({ code: "conflict" });
});
