import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ACTIVITY_INTERNAL } from "@jiaoji/schema";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { createActivityReader } from "../src/read";
import {
  admin,
  conference,
  drawing,
  paper,
  endsAt,
  guest,
  owner,
  peer,
  staff,
} from "./fixtures/conference";
import { makeProject, makeTeam, moderationRoom } from "./fixtures/moderation";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let scene: ReturnType<typeof conference>;

beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60_000);
beforeEach(() => {
  scene = conference(db);
});
afterAll(async () => storage?.pg.close());

const close = (row: { id: string; version: number }) =>
  scene.service.update(admin, scene.id, row.id, { open: false, version: row.version });

async function firstTable() {
  const report = await scene.service.report(admin, scene.id);
  const table = ACTIVITY_INTERNAL.report.output.parse(report).tables[0]!;
  expect(table.admission_ids).toHaveLength(table.rows.length);
  return table;
}

it("创建者和管理员可核对到场及缺勤，重名也按当次入场区分，导出单元格不放编号", async () => {
  const board = await scene.checkin();
  await scene.mark(staff, board.id, guest);
  await scene.scan(peer, board.id, (await scene.code(staff, board.id)).token);
  const table = await firstTable();
  expect(table.columns).toEqual(["姓名", "签到时间", "方式", "到场状态"]);
  const ids = table.admission_ids!;
  expect(ids).toHaveLength(4);
  expect(ids).not.toContain(scene.admissions.get(owner));
  const forUser = (id: string) => table.rows[ids.indexOf(scene.admissions.get(id)!)];
  expect(forUser(guest)).toEqual(["陆禾", expect.any(String), "工作人员补签", "已签到"]);
  expect(forUser(peer)).toEqual(["沈图", expect.any(String), "扫码", "已签到"]);
  expect(forUser(admin)).toEqual(["沈图", "", "", "未签到"]);
  expect(forUser(staff)).toEqual(["沈图", "", "", "未签到"]);
  for (const value of [...scene.members, ...scene.admissions.values()]) {
    expect(JSON.stringify(table.rows)).not.toContain(value);
  }
  expect(
    ACTIVITY_INTERNAL.report.output.safeParse({
      sections: [],
      tables: [{ ...table, admission_ids: ids.slice(1) }],
    }).success,
  ).toBe(false);
  await expect(scene.service.report(staff, scene.id)).rejects.toMatchObject({ code: "forbidden" });
  await expect(scene.service.report(guest, scene.id)).rejects.toMatchObject({ code: "forbidden" });
});

it("同名者跨厅签到按人去重，重复补签、撤销、重入和退场后仍与明细相符", async () => {
  const board = await scene.schedule();
  const east = await scene.checkin(board.id, drawing.id);
  const west = await scene.checkin(board.id, paper.id);
  async function verify(visits: number, unique: number) {
    const report = ACTIVITY_INTERNAL.report.output.parse(
      await scene.service.report(owner, scene.id),
    );
    const summary = report.tables.find((t) => t.name === "签到汇总")!;
    expect(summary.rows.at(-1)).toEqual(["", "所有签到合计", String(visits), String(unique)]);
    expect(summary.admission_ids).toBeUndefined();
    expect(JSON.stringify(summary)).not.toMatch(/沈图|陆禾|核对号|参加者/);
    const details = report.tables.filter((t) => t.name !== "签到汇总");
    expect(details.flatMap((t) => t.rows.filter((row) => row[3] === "已签到"))).toHaveLength(
      visits,
    );
    expect(report.sections.find((section) => section.title === "签到汇总")?.metrics).toEqual([
      { label: "总签到人次", value: String(visits) },
      { label: "到场人数（去重）", value: String(unique) },
    ]);
  }
  await verify(0, 0);
  await scene.mark(staff, east.id, peer);
  await scene.mark(staff, east.id, peer);
  await scene.mark(staff, west.id, peer);
  await scene.mark(staff, west.id, admin);
  await verify(3, 2);
  await scene.mark(staff, west.id, peer, false);
  await verify(2, 2);
  scene.admissions.set(peer, randomUUID());
  await verify(1, 1);
  scene.members.delete(admin);
  await verify(0, 0);
});

it("未连日程的多个整场签到仍有独立序号，并在会场对照中保留主办方命名", async () => {
  const first = await scene.checkin();
  const second = await scene.checkin();
  await scene.service.update(admin, scene.id, second.id, {
    version: second.version,
    title: "东门签到",
  });
  expect(await scene.view(guest, first.id)).toMatchObject({
    session_label: "整场活动 · 第 1 处签到",
  });
  expect(await scene.view(guest, second.id)).toMatchObject({
    session_label: "整场活动 · 第 2 处签到",
  });
  const { tables } = await scene.service.report(owner, scene.id);
  expect(tables.find((t) => t.name === "签到汇总")?.rows).toContainEqual([
    "签到 2.csv",
    "东门签到 · 整场活动 · 第 2 处签到",
    "0",
    "0",
  ]);
});

it("活动结束且签到关闭后仍可核对补录，移出成员和旧入场不再出现在表里", async () => {
  const board = await scene.checkin();
  await scene.mark(staff, board.id, guest);
  const old = scene.admissions.get(guest)!;
  scene.admissions.set(guest, randomUUID());
  scene.members.delete(peer);
  await close(board);
  scene.time.millis = endsAt;
  await scene.mark(admin, board.id, staff);
  const table = await firstTable();
  expect(table.admission_ids).not.toContain(old);
  expect(table.admission_ids).not.toContain(scene.admissions.get(peer));
  expect(table.rows).toHaveLength(3);
  expect(table.rows).toContainEqual(["陆禾", "", "", "未签到"]);
  expect(table.rows).toContainEqual([
    "沈图",
    new Date(endsAt).toISOString(),
    "管理员补签",
    "已签到",
  ]);
  scene.members.delete(admin);
  await expect(firstTable()).rejects.toMatchObject({ code: "not_found" });
});

it("推荐旧入口只给当前开放的签到、组队和项目，关掉一场签到不影响其余场次", async () => {
  const first = await scene.checkin();
  const second = await scene.checkin();
  await scene.mark(staff, first.id, guest);
  await scene.mark(admin, second.id, peer);
  const reader = createActivityReader(db, scene.signups);
  await close(first);
  expect(await reader.pool(scene.id, "checked_in")).toEqual([peer]);
  await close(second);
  expect(await reader.pool(scene.id, "checked_in")).toBeNull();
  const room = moderationRoom(db);
  const teams = await makeTeam(room);
  const { input } = await makeProject(room);
  const old = createActivityReader(db, room.signups);
  expect(await old.projects(room.id)).toHaveLength(1);
  expect(await old.pool(room.id, "no_team")).not.toBeNull();
  for (const id of [teams.activity_id, input.activity_id]) {
    const row = await room.view(room.host, id);
    await room.service.update(room.host, room.id, id, { version: row.version, open: false });
  }
  expect(await old.projects(room.id)).toEqual([]);
  expect(await old.pool(room.id, "no_team")).toBeNull();
});

it("已提交的团队作品可留在看板，但推荐依据不能带出已被移出的原队员", async () => {
  const room = moderationRoom(db);
  const { activity_id: board, target_id: team_id } = await makeTeam(room);
  await room.act(room.other, board, "apply", { team_id, note: "一起记录路线" });
  await room.act(room.leader, board, "accept", { team_id, user_id: room.other });
  await makeProject(room, board);
  const reader = createActivityReader(db, room.signups);
  expect((await reader.projects(room.id))[0]!.members.sort()).toEqual(
    [room.leader, room.other].sort(),
  );
  room.roles.delete(room.other);
  expect((await reader.projects(room.id))[0]!.members).toEqual([room.leader]);
  room.roles.delete(room.leader);
  expect(await reader.projects(room.id)).toEqual([]);
});
