import { randomUUID } from "node:crypto";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import type { UpdateActivity } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { activities, activityActions } from "../src/db";
import { CODE_WINDOW_MS } from "../src/modules/checkin";
import { eraseActivityData } from "../src/service";
import { createActivityReader } from "../src/read";
import {
  admin,
  conference,
  drawing,
  endsAt,
  guest,
  opensAt,
  outsider,
  owner,
  paper,
  peer,
  staff,
} from "./fixtures/conference";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let scene: ReturnType<typeof conference>;
const conflict = { code: "conflict" };
const denied = { code: "forbidden" };
const missing = { code: "not_found" };
const invalid = { code: "validation_failed" };

beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60_000);
beforeEach(() => {
  scene = conference(db);
});
afterAll(async () => storage?.pg.close());

it("分场签到只认同一场活动接入的环节，不能删掉还在使用的场次", async () => {
  const board = await scene.schedule();
  await expect(scene.checkin(undefined, drawing.id)).rejects.toMatchObject(invalid);
  await expect(scene.checkin(board.id, randomUUID())).rejects.toMatchObject(invalid);
  const foreign = await conference(db).schedule();
  await expect(scene.checkin(foreign.id, drawing.id)).rejects.toMatchObject(invalid);
  const linked = await scene.checkin(board.id, drawing.id);
  await expect(scene.checkin(linked.id, drawing.id)).rejects.toMatchObject(invalid);
  await expect(scene.edit(board, [paper])).rejects.toMatchObject(invalid);
  await expect(scene.service.remove(owner, scene.id, board.id)).rejects.toMatchObject(conflict);
  await expect(scene.service.remove(owner, scene.id, board.id.toUpperCase())).rejects.toMatchObject(
    conflict,
  );
});

it("待配的会议日程能先保存，选定环节之前不能误作整场签到", async () => {
  const board = await scene.schedule();
  const pending = await scene.checkin(board.id);
  await expect(scene.code(staff, pending.id)).rejects.toMatchObject(conflict);
  await expect(scene.scan(guest, pending.id, "old")).rejects.toMatchObject(conflict);
  await expect(scene.mark(owner, pending.id, guest)).rejects.toMatchObject(conflict);
  await scene.service.update(admin, scene.id, pending.id, {
    version: pending.version,
    config: { item_id: paper.id },
  });
  await scene.scan(guest, pending.id, (await scene.code(staff, pending.id)).token);
  expect(await scene.view(owner, pending.id)).toMatchObject({ present: [{ user_id: guest }] });
});

it("关闭上游日程后不能继续发码或扫码，重开后换新码且不清原记录", async () => {
  const board = await scene.schedule();
  const linked = await scene.checkin(board.id, drawing.id);
  const old = await scene.code(staff, linked.id);
  await scene.scan(peer, linked.id, old.token);
  const closed = await scene.service.update(admin, scene.id, board.id, {
    version: board.version,
    open: false,
  });
  await expect(scene.code(owner, linked.id)).rejects.toMatchObject(conflict);
  await expect(scene.scan(guest, linked.id, old.token)).rejects.toMatchObject(conflict);
  await expect(scene.mark(staff, linked.id, guest)).rejects.toMatchObject(conflict);
  await scene.mark(admin, linked.id, guest);
  expect(await scene.view(guest, linked.id)).toMatchObject({ source: "admin" });
  await scene.mark(owner, linked.id, guest, false);
  expect(await scene.view(owner, linked.id)).toMatchObject({ present: [{ user_id: peer }] });
  await scene.service.update(owner, scene.id, board.id, { version: closed.version, open: true });
  await expect(scene.scan(guest, linked.id, old.token)).rejects.toMatchObject(invalid);
  const fresh = await scene.code(staff, linked.id);
  await scene.scan(guest, linked.id, fresh.token);
});

it("换厅只更新受影响会场的码，另一会场不受影响", async () => {
  const board = await scene.schedule();
  const east = await scene.checkin(board.id, drawing.id);
  const west = await scene.checkin(board.id, paper.id);
  const original = await scene.code(staff, east.id);
  const unchanged = await scene.code(staff, west.id);
  await scene.edit(board, [{ ...drawing, location: "北厅" }, paper]);
  await expect(scene.scan(guest, east.id, original.token)).rejects.toMatchObject(invalid);
  await scene.scan(guest, west.id, unchanged.token);
  await scene.scan(peer, east.id, (await scene.code(staff, east.id)).token);
});

it("同一张日程分场签到互不代替，收藏不代签，报表按板块分开", async () => {
  const board = await scene.schedule();
  const east = await scene.checkin(board.id, drawing.id);
  const west = await scene.checkin(board.id, paper.id);
  await scene.favorite(guest, board.id, paper.id);
  const first = await scene.code(staff, east.id);
  await expect(scene.scan(guest, west.id, first.token)).rejects.toMatchObject(invalid);
  await scene.scan(guest, east.id, first.token);
  expect(await scene.view(guest, west.id)).toMatchObject({ checked_in_at: null });
  expect(await scene.view(owner, west.id)).toMatchObject({ present: [] });
  const next = await scene.code(admin, west.id);
  await scene.scan(peer, west.id, next.token);
  expect(await scene.view(owner, east.id)).toMatchObject({ present: [{ user_id: guest }] });
  expect(await scene.view(owner, west.id)).toMatchObject({ present: [{ user_id: peer }] });
  const report = await scene.service.report(owner, scene.id);
  const details = report.tables.filter((table) => table.name !== "签到汇总");
  const checked = details.map((table) =>
    table.rows.filter((row) => row[3] === "已签到").map((row) => row[0]),
  );
  expect(checked).toEqual([["陆禾"], ["沈图"]]);
  expect(details.map((table) => table.rows.length)).toEqual([4, 4]);
  expect(report.tables.find((table) => table.name === "签到汇总")?.rows).toEqual([
    ["签到.csv", "甲场 · 手绘图谱 · 东厅", "1", "1"],
    ["签到 2.csv", "乙场 · 纸桥工作坊 · 西厅", "1", "1"],
    ["", "所有签到合计", "2", "2"],
  ]);
});

it("有签到后不能更换环节、拆掉日程或转接同编号的另一张日程", async () => {
  const board = await scene.schedule();
  const copy = await scene.schedule();
  const linked = await scene.checkin(board.id, drawing.id);
  await scene.mark(staff, linked.id, guest);
  const edits: Omit<UpdateActivity, "version">[] = [
    { config: { item_id: paper.id } },
    { config: { item_id: null }, links: {} },
    { links: { sessions: copy.id } },
  ];
  for (const change of edits) {
    await expect(
      scene.service.update(owner, scene.id, linked.id, { version: linked.version, ...change }),
    ).rejects.toMatchObject(conflict);
  }
  expect(await scene.view(owner, linked.id)).toMatchObject({ present: [{ user_id: guest }] });
});

it("未签到时可更换分场，但旧屏幕的码不再能用", async () => {
  const board = await scene.schedule();
  const linked = await scene.checkin(board.id, drawing.id);
  const old = await scene.code(staff, linked.id);
  await scene.service.update(owner, scene.id, linked.id, {
    version: linked.version,
    config: { item_id: paper.id },
  });
  await expect(scene.scan(guest, linked.id, old.token)).rejects.toMatchObject(invalid);
  const fresh = await scene.code(owner, linked.id);
  await scene.scan(guest, linked.id, fresh.token);
});

it("卡在最后可接受窗口和过期瞬间，扫码人可用新码重试", async () => {
  const { id } = await scene.checkin();
  const code = await scene.code(owner, id);
  expect(code.refresh_in).toBe(30);
  scene.time.millis = opensAt + 4 * CODE_WINDOW_MS - 1;
  await scene.scan(guest, id, code.token);
  scene.time.millis++;
  await expect(scene.scan(peer, id, code.token)).rejects.toMatchObject(invalid);
  const fresh = await scene.code(staff, id);
  expect(fresh.token).not.toEqual(code.token);
  await scene.scan(peer, id, fresh.token);
  expect(await scene.view(peer, id)).toMatchObject({
    checked_in_at: new Date(scene.time.millis).toISOString(),
  });
});

it("重发原请求和再次扫码只记首个到场时间，不存可用签到码", async () => {
  const { id } = await scene.checkin();
  const { token } = await scene.code(staff, id);
  const request = randomUUID();
  await scene.scan(guest, id, token, request);
  scene.time.millis++;
  await scene.scan(guest, id, token, request);
  await scene.scan(guest, id, token);
  await scene.mark(staff, id, guest);
  const at = new Date(opensAt).toISOString();
  expect(await scene.view(owner, id)).toMatchObject({
    present: [{ user_id: guest, at, by: "scan" }],
  });
  const view = await scene.view(guest, id);
  expect(view).toMatchObject({ checked_in_at: at, source: "scan" });
  expect(view).not.toHaveProperty("present");
  expect(view).not.toHaveProperty("expected");
  const receipts = await db
    .select()
    .from(activityActions)
    .where(eq(activityActions.activityId, id));
  expect(receipts.filter((r) => r.requestId === request)).toHaveLength(1);
  expect(JSON.stringify(receipts)).not.toContain(token);
});

it.each([
  [staff, "staff", "工作人员"],
  [admin, "admin", "管理员"],
  [owner, "owner", "创建者"],
])("补签人 %s 恪守首次记录，来源 %s 可核对，其他人看不到", async (by, source, label) => {
  const { id } = await scene.checkin();
  await scene.mark(by!, id, guest);
  await scene.scan(guest, id, (await scene.code(staff, id)).token);
  expect(await scene.view(guest, id)).toMatchObject({ source });
  expect(await scene.view(peer, id)).toMatchObject({ source: null, checked_in_at: null });
  expect(await scene.view(staff, id)).toMatchObject({
    present: [{ user_id: guest, by: "organizer", source }],
  });
  const { tables } = await scene.service.report(admin, scene.id);
  expect(tables[0]!.rows[0]!.join(" ")).toContain(label);
  await scene.mark(owner, id, guest, false);
  expect(await scene.view(guest, id)).toMatchObject({ source: null, checked_in_at: null });
});

it("嘉宾不继承工作人员权限，移出与注销后不应补签、看到或计入他人记录", async () => {
  const { id } = await scene.checkin();
  await expect(scene.code(guest, id)).rejects.toMatchObject(denied);
  await expect(scene.mark(guest, id, peer)).rejects.toMatchObject(denied);
  await expect(scene.service.report(staff, scene.id)).rejects.toMatchObject(denied);
  await expect(scene.mark(staff, id, outsider)).rejects.toMatchObject(missing);
  await scene.mark(staff, id, guest);
  scene.members.delete(guest);
  await expect(scene.mark(staff, id, guest)).rejects.toMatchObject(missing);
  expect(await scene.view(owner, id)).toMatchObject({ expected: 3, present: [] });
  scene.members.add(guest);
  await eraseActivityData(db, guest);
  expect(await scene.view(owner, id)).toMatchObject({ expected: 4, present: [] });
});

it("正好结束时所有角色关闭发码和扫码，工作人员停补签，管理者仍能补录", async () => {
  const { id } = await scene.checkin();
  scene.time.millis = endsAt - 1;
  const { token } = await scene.code(staff, id);
  await scene.scan(guest, id, token);
  scene.time.millis = endsAt;
  for (const user of [staff, admin, owner]) {
    await expect(scene.code(user, id)).rejects.toMatchObject(conflict);
  }
  for (const user of [staff, admin, peer]) {
    await expect(scene.scan(user, id, token)).rejects.toMatchObject(conflict);
  }
  await expect(scene.mark(staff, id, peer)).rejects.toMatchObject(conflict);
  await scene.mark(admin, id, peer);
  await scene.mark(owner, id, guest, false);
  expect(await scene.view(owner, id)).toMatchObject({
    present: [{ user_id: peer, source: "admin" }],
  });
});

it("管理员本人可作为成员扫码，未参会的创建者只能管理现场", async () => {
  const { id } = await scene.checkin();
  const { token } = await scene.code(owner, id);
  await expect(scene.scan(owner, id, token)).rejects.toMatchObject(denied);
  await expect(scene.mark(staff, id, owner)).rejects.toMatchObject(missing);
  await scene.scan(admin, id, token);
  expect(await scene.view(owner, id)).toMatchObject({
    present: [{ user_id: admin, source: "scan" }],
  });
});

it("重新入场不继承上次签到，报表与下游只读当次记录，入场标识不外露", async () => {
  const { id } = await scene.checkin();
  const reader = createActivityReader(db, scene.signups);
  const checked = () => reader.pool(scene.id, "checked_in");
  await scene.mark(staff, id, guest);
  await scene.scan(peer, id, (await scene.code(owner, id)).token);
  const first = await scene.view(owner, id);
  expect(JSON.stringify(first)).not.toContain(scene.admissions.get(guest));
  expect(await checked()).toHaveLength(2);
  scene.admissions.set(guest, randomUUID());
  scene.admissions.set(peer, randomUUID());
  expect(await scene.view(guest, id)).toMatchObject({ source: null, checked_in_at: null });
  expect(await scene.view(owner, id)).toMatchObject({ present: [] });
  const rows = (await scene.service.report(admin, scene.id)).tables[0]!.rows;
  expect(rows).toHaveLength(4);
  expect(rows.every((row) => row[3] === "未签到" && !row[1] && !row[2])).toBe(true);
  expect(await checked()).toEqual([]);
  await scene.scan(guest, id, (await scene.code(owner, id)).token);
  await scene.mark(admin, id, peer);
  expect(await scene.view(guest, id)).toMatchObject({ source: "scan" });
  expect(await scene.view(peer, id)).toMatchObject({ source: "admin" });
  expect(await checked()).toHaveLength(2);
});

it("报名服务未确认本次入场编号，禁止产生无归属的新签到或补签", async () => {
  const { id } = await scene.checkin();
  const { token } = await scene.code(staff, id);
  scene.admissions.delete(guest);
  await expect(scene.scan(guest, id, token)).rejects.toMatchObject(conflict);
  await expect(scene.mark(admin, id, guest)).rejects.toMatchObject(conflict);
  expect(await scene.view(owner, id)).toMatchObject({ present: [] });
  scene.admissions.set(guest, randomUUID());
  await scene.scan(guest, id, token);
  expect(await scene.view(guest, id)).toMatchObject({ source: "scan" });
});

it("旧补签没有操作角色，仍可查到人工补签且不猜角色", async () => {
  const { id } = await scene.checkin();
  const at = new Date(opensAt).toISOString();
  await db
    .update(activities)
    .set({
      state: {
        secret: randomUUID(),
        present: { [guest]: { at, by: "organizer" }, [peer]: { at, by: "scan" } },
      },
    })
    .where(eq(activities.id, id));
  scene.time.millis += 60_000;
  scene.admissions.delete(guest);
  scene.admissions.delete(peer);
  await scene.scan(guest, id, (await scene.code(staff, id)).token);
  await scene.mark(owner, id, peer);
  expect(await scene.view(guest, id)).toMatchObject({ source: "manual", checked_in_at: at });
  expect(await scene.view(peer, id)).toMatchObject({ source: "scan", checked_in_at: at });
  const { tables } = await scene.service.report(owner, scene.id);
  const history = tables[0]!.rows.filter((row) => row[3] === "历史签到，入场待核实");
  expect(history).toHaveLength(2);
  expect(history).toContainEqual(["陆禾", at, "补签", "历史签到，入场待核实"]);
  expect(history).toContainEqual(["沈图", at, "扫码", "历史签到，入场待核实"]);
});

it("活动结束后普通成员仍可收藏和取消，不绕过手动关闭的板块", async () => {
  const board = await scene.schedule();
  scene.time.millis = endsAt;
  await scene.favorite(guest, board.id, drawing.id);
  await scene.favorite(guest, board.id, drawing.id, false);
  await scene.service.update(owner, scene.id, board.id, { version: board.version, open: false });
  await expect(scene.favorite(guest, board.id, drawing.id)).rejects.toMatchObject(conflict);
});

it("等待板块锁期间跨过结束时刻，不能再记签到", async () => {
  const { id } = await scene.checkin();
  scene.time.millis = endsAt - 1;
  const { token } = await scene.code(owner, id);
  scene.time.step = 1;
  await expect(scene.scan(peer, id, token)).rejects.toMatchObject(conflict);
  expect(await scene.view(owner, id)).toMatchObject({ present: [] });
});

it("关板块后停止发码、扫码和工作人员补签，重开不能重用旧码", async () => {
  const board = await scene.checkin();
  const { token } = await scene.code(owner, board.id);
  const closed = await scene.service.update(owner, scene.id, board.id, {
    version: board.version,
    open: false,
  });
  await expect(scene.code(staff, board.id)).rejects.toMatchObject(conflict);
  await expect(scene.scan(admin, board.id, token)).rejects.toMatchObject(conflict);
  await expect(scene.mark(staff, board.id, peer)).rejects.toMatchObject(conflict);
  await scene.mark(owner, board.id, guest);
  await scene.service.update(owner, scene.id, board.id, { version: closed.version, open: true });
  await expect(scene.scan(peer, board.id, token)).rejects.toMatchObject(invalid);
  await scene.scan(peer, board.id, (await scene.code(staff, board.id)).token);
});

it("结束时间缺失或不可解析时不允许继续扫码，明确无截止时间仍可签", async () => {
  const { id } = await scene.checkin();
  const { token } = await scene.code(owner, id);
  scene.gates.events = [];
  await expect(scene.scan(peer, id, token)).rejects.toMatchObject(missing);
  scene.gates.events = [scene.gate];
  scene.gate.ends_at = "unavailable";
  await expect(scene.scan(peer, id, token)).rejects.toMatchObject(conflict);
  scene.gate.ends_at = null;
  await scene.scan(peer, id, token);
});
