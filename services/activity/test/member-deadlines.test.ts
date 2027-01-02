import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { activityActions } from "../src/db";
import { admin, drawing, endsAt, guest, owner, peer, staff } from "./fixtures/conference";
import { exhibition, limits, participantRoom } from "./fixtures/participant-room";
import { bridgeTasks } from "./fixtures/paper-bridge";
import {
  artist,
  assembleTeam,
  base,
  closesAt,
  host,
  project,
  projectFixture,
} from "./fixtures/project-samples";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const conflict = { code: "conflict" };

beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60_000);
afterAll(async () => storage?.pg.close());

const receipts = (board: string) =>
  db.select().from(activityActions).where(eq(activityActions.activityId, board));

it.each(limits)("%s，兼任管理员不能新建队伍、申请或撤回申请，不多发通知", async (limit) => {
  const scene = participantRoom(db);
  const { row, create, apply, manage } = await scene.team();
  const team_id = await create(guest);
  const other = await create(peer);
  await apply(admin, team_id);
  const before = await receipts(row.id);
  await scene.stop(row, limit);
  await expect(apply(admin, other)).rejects.toMatchObject(conflict);
  await expect(manage("withdraw", { team_id })).rejects.toMatchObject(conflict);
  await expect(create(admin)).rejects.toMatchObject(conflict);
  await expect(create(owner)).rejects.toMatchObject(conflict);
  expect(await scene.notices()).toHaveLength(1);
  expect(await receipts(row.id)).toEqual(before);
});

it.each(limits)("%s，管理员当队长不能改缺口、批申请、退队或移除本人", async (limit) => {
  const scene = participantRoom(db);
  const { row, create, apply, manage } = await scene.team();
  const team_id = await create(admin);
  await apply(guest, team_id);
  await scene.stop(row, limit);
  await expect(manage("update", { team_id, gaps: [] })).rejects.toMatchObject(conflict);
  for (const action of ["accept", "reject"]) {
    await expect(manage(action, { team_id, user_id: guest })).rejects.toMatchObject(conflict);
  }
  await expect(manage("leave", { team_id })).rejects.toMatchObject(conflict);
  await expect(manage("remove", { team_id, user_id: admin })).rejects.toMatchObject(conflict);
  await expect(manage("disband", { team_id })).rejects.toMatchObject(conflict);
  expect(await scene.notices()).toHaveLength(1);
  expect(await scene.view(admin, row.id)).toMatchObject({ my_team_id: team_id });
});

it.each(limits)("%s，管理者仍可处理其他队伍，普通队长不得借管理动作绕过", async (limit) => {
  const scene = participantRoom(db);
  const { row, create, apply, manage } = await scene.team();
  const team_id = await create(guest);
  const target = { team_id, user_id: peer };
  await apply(peer, team_id);
  await scene.act(guest, row.id, "accept", target);
  await scene.stop(row, limit);
  await expect(scene.act(guest, row.id, "remove", target)).rejects.toMatchObject(conflict);
  await expect(scene.act(guest, row.id, "disband", { team_id })).rejects.toMatchObject(conflict);
  await manage("remove", target);
  expect(await scene.view(peer, row.id)).toMatchObject({ my_team_id: null });
  await manage("disband", { team_id });
  expect(await scene.view(guest, row.id)).toMatchObject({ teams: [] });
});

it("关组队板块后管理员也不能用旧建队请求重放，等待执行时跨过活动结束同样拒绝", async () => {
  const scene = participantRoom(db);
  const first = await scene.team();
  const request = randomUUID();
  await first.create(admin, request);
  await scene.stop(first.row, "手动关闭");
  await expect(first.create(admin, request)).rejects.toMatchObject(conflict);
  const second = await scene.team();
  scene.time.millis = endsAt - 1;
  scene.time.step = 1;
  await expect(second.create(admin)).rejects.toMatchObject(conflict);
  expect(await receipts(second.row.id)).toHaveLength(0);
});

it.each(limits)("%s，管理员不能投票或改票，只有有效评委能在赛期内继续评分", async (limit) => {
  const scene = await exhibition(db);
  const { contest, vote, score, entry_id, view, act } = scene;
  if (limit === "活动结束") scene.time.millis = endsAt - 1;
  await vote(true);
  await scene.stop(contest, limit);
  await expect(vote(false)).rejects.toMatchObject(conflict);
  await expect(act(owner, contest.id, "vote", { entry_id, on: true })).rejects.toMatchObject(
    conflict,
  );
  if (limit === "活动结束") await score();
  else await expect(score()).rejects.toMatchObject(conflict);
  expect(await view(admin, contest.id)).toMatchObject({ my_votes: [entry_id] });
  await act(admin, contest.id, "publish", {});
  await expect(score()).rejects.toMatchObject(conflict);
});

it("上游作品看板关闭，比赛旧入口不再接受打分或投票，保留原票", async () => {
  const scene = await exhibition(db);
  await scene.vote(true);
  await scene.stop(scene.board, "手动关闭");
  await expect(scene.vote(false)).rejects.toMatchObject(conflict);
  await expect(scene.score()).rejects.toMatchObject(conflict);
  expect(await scene.view(admin, scene.contest.id)).toMatchObject({ my_votes: [scene.entry_id] });
});

it.each(limits)("%s，管理员不能改自己的作品或撤回，仍可撤下他人作品", async (limit) => {
  const scene = await exhibition(db);
  const { board, act } = scene;
  const result = await act(admin, board.id, "submit", project);
  if (result.kind !== "board") throw Error("缺少作品");
  const mine = result.data.entries.find((entry) => entry.mine)!;
  const remove = (entry_id: string) => act(admin, board.id, "remove", { entry_id });
  await scene.stop(board, limit);
  await expect(act(admin, board.id, "submit", project)).rejects.toMatchObject(conflict);
  await expect(remove(mine.id)).rejects.toMatchObject(conflict);
  await remove(scene.entry_id);
  expect(await scene.view(admin, board.id)).toMatchObject({ entries: [{ id: mine.id }] });
});

it("扫码与人工补签分开，兼任管理者的本人补签仍标明来源，收藏不因活动结束被拒", async () => {
  const scene = participantRoom(db);
  const checkin = await scene.checkin();
  const schedule = await scene.schedule();
  scene.time.millis = endsAt - 1;
  const { token } = await scene.code(admin, checkin.id);
  await scene.mark(staff, checkin.id, staff);
  scene.time.millis = endsAt;
  await expect(scene.scan(admin, checkin.id, token)).rejects.toMatchObject(conflict);
  await expect(scene.mark(staff, checkin.id, guest)).rejects.toMatchObject(conflict);
  await scene.mark(admin, checkin.id, admin);
  expect(await scene.view(admin, checkin.id)).toMatchObject({
    source: "admin",
    present: expect.arrayContaining([expect.objectContaining({ user_id: staff, source: "staff" })]),
  });
  await scene.favorite(admin, schedule.id, drawing.id);
  await scene.stop(schedule, "手动关闭");
  await expect(scene.favorite(admin, schedule.id, drawing.id, false)).rejects.toMatchObject(
    conflict,
  );
});

it.each(limits)("%s，管理员的本人打卡仍受限，可补记他人任务", async (limit) => {
  const scene = participantRoom(db);
  const task_id = bridgeTasks.self.id;
  const row = await scene.service.create(owner, scene.id, {
    kind: "tasks",
    config: { tasks: [bridgeTasks.self], closes_at: null },
  });
  await scene.stop(row, limit);
  await expect(scene.act(admin, row.id, "complete", { task_id })).rejects.toMatchObject(conflict);
  await scene.act(admin, row.id, "mark", { task_id, user_id: guest, done: true });
  expect(await scene.view(guest, row.id)).toMatchObject({
    done: { [task_id]: expect.any(String) },
  });
});

it.each(limits)("%s，管理员不能借管理权限撤下自己项目的附件", async (limit) => {
  const room = await projectFixture(db);
  const mine = (await room.submit(host)).entries[0]!;
  const file = await room.start(mine.id, host);
  await room.complete(file.id, host);
  expect((await room.list(host)).files[0]).toMatchObject({ removable: true });
  if (limit === "活动结束") room.event.ends_at = new Date(base).toISOString();
  if (limit === "板块截止") room.setTime(Date.parse(closesAt));
  if (limit === "手动关闭") await room.close();
  expect((await room.list(host)).files[0]).toMatchObject({ removable: false });
  await expect(
    room.service.fileRemove(host, room.event.id, room.board.id, file.id),
  ).rejects.toMatchObject({ code: "forbidden" });
  expect(room.files.remove).not.toHaveBeenCalled();
});

it("团队交件后管理员才加入该队，仍按本人作品处理，不能越过活动结束撤回", async () => {
  const room = await projectFixture(db, true);
  const team_id = await assembleTeam(room);
  const entry_id = (await room.submit()).entries[0]!.id;
  const file = await room.start(entry_id);
  await room.complete(file.id);
  await room.perform(room.teams!.id, host, "apply", { team_id, note: "一起画图" });
  await room.perform(room.teams!.id, artist, "accept", { team_id, user_id: host });
  room.event.ends_at = new Date(base).toISOString();
  await expect(room.perform(room.board.id, host, "remove", { entry_id })).rejects.toMatchObject(
    conflict,
  );
  expect((await room.list(host)).files[0]).toMatchObject({ removable: false });
});

it("报名资格撤销、活动撤下或结束时间不可用，管理者旧入口不能继续投票或建队", async () => {
  const scene = await exhibition(db);
  const { row, create } = await scene.team();
  await scene.vote(true);
  scene.gate.ends_at = "无效结束时间";
  await expect(scene.vote(false)).rejects.toMatchObject(conflict);
  await expect(create(admin)).rejects.toMatchObject(conflict);
  scene.gates.events.length = 0;
  const missing = { code: "not_found" };
  await expect(create(admin)).rejects.toMatchObject(missing);
  await expect(scene.vote(false)).rejects.toMatchObject(missing);
  scene.gate.ends_at = null;
  scene.gates.events.push(scene.gate);
  scene.members.delete(admin);
  await expect(scene.score()).rejects.toMatchObject(missing);
  await expect(scene.vote(false)).rejects.toMatchObject(missing);
  await expect(create(admin)).rejects.toMatchObject(missing);
  expect(await receipts(row.id)).toHaveLength(0);
});

it("原建队、交件和投票请求在各自板块到期时不能凭旧回执拿到成功", async () => {
  const scene = await exhibition(db);
  const team = await scene.team();
  const create = randomUUID();
  const submit = randomUUID();
  const vote = randomUUID();
  const submitAgain = () => scene.act(admin, scene.board.id, "submit", project, submit);
  await team.create(admin, create);
  await submitAgain();
  await scene.vote(true, vote);
  for (const row of [team.row, scene.board, scene.contest]) await scene.stop(row, "板块截止");
  await expect(team.create(admin, create)).rejects.toMatchObject(conflict);
  await expect(submitAgain()).rejects.toMatchObject(conflict);
  await expect(scene.vote(true, vote)).rejects.toMatchObject(conflict);
});

it("解散他队成功后原操作可安全重试，不能因目标已经消失而报错", async () => {
  const scene = participantRoom(db);
  const team = await scene.team();
  const team_id = await team.create(guest);
  const request = randomUUID();
  await scene.stop(team.row, "手动关闭");
  const disband = () => scene.act(admin, team.row.id, "disband", { team_id }, request);
  await disband();
  await expect(disband()).resolves.toMatchObject({ data: { teams: [] } });
  await expect(scene.act(admin, team.row.id, "disband", { team_id })).rejects.toMatchObject(
    conflict,
  );
  expect(await receipts(team.row.id)).toHaveLength(2);
});

it("核对附件期间跨过交件截止时间，管理员也不能再移除本人附件", async () => {
  const room = await projectFixture(db);
  const mine = (await room.submit(host)).entries[0]!;
  const file = await room.start(mine.id, host);
  await room.complete(file.id, host);
  room.setTime(Date.parse(closesAt) - 1);
  const list = room.files.list;
  room.files.list = async () => {
    room.setTime(Date.parse(closesAt));
    return list();
  };
  await expect(
    room.service.fileRemove(host, room.event.id, room.board.id, file.id),
  ).rejects.toMatchObject({ code: "forbidden" });
  expect(room.files.remove).not.toHaveBeenCalled();
});

it("结束后管理者撤下他人作品，旧操作重试时作品已不存在仍返回同一结果", async () => {
  const scene = await exhibition(db);
  await scene.stop(scene.board, "活动结束");
  const request = randomUUID();
  const remove = () =>
    scene.act(admin, scene.board.id, "remove", { entry_id: scene.entry_id }, request);
  await remove();
  await expect(remove()).resolves.toMatchObject({ data: { entries: [] } });
  await expect(
    scene.act(admin, scene.board.id, "remove", { entry_id: scene.entry_id }),
  ).rejects.toMatchObject(conflict);
  expect(await receipts(scene.board.id)).toHaveLength(2);
});
