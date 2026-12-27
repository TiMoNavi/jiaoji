import type { Db } from "@jiaoji/db";
import { randomUUID } from "node:crypto";
import { allocateReferences } from "../src/attendance/reference";
import { createTestDb } from "@jiaoji/db/testing";
import type { OnsitePeople } from "@jiaoji/schema";
import { createApp, type CardReader } from "@jiaoji/server";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createActivityModule } from "../src";
import { bridgeTasks } from "./fixtures/paper-bridge";
import {
  admin,
  conference,
  drawing,
  endsAt,
  guest,
  opensAt,
  outsider,
  owner,
  peer,
  staff,
} from "./fixtures/conference";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let room: ReturnType<typeof conference>;
const conflict = { code: "conflict" };
const denied = { code: "forbidden" };
const missing = { code: "not_found" };
const config = { tasks: [bridgeTasks.manual], closes_at: null };

beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60_000);
beforeEach(() => {
  room = conference(db);
});
afterAll(async () => storage?.pg.close());

function people(board: string, user = staff) {
  return room.service.query(user, room.id, board, "people") as Promise<OnsitePeople>;
}

function accountDirectory() {
  return vi.fn<CardReader>(
    async (ids) =>
      new Map(
        ids
          .filter((id) => id !== peer)
          .map((id) => [
            id,
            {
              id,
              displayName: id === guest ? "陆禾" : "沈图",
              handle: "not-for-display",
              status: id === admin ? "deleting" : "active",
              avatarUpdatedAt: new Date(),
            },
          ]),
      ),
  );
}

function route() {
  const cards = accountDirectory();
  const module = createActivityModule(
    db,
    async (request) => request.headers.get("X-Test-User"),
    "https://paper.example",
    {
      clock: () => new Date(room.time.millis),
      signups: { ...room.signups, matchEvent: async () => ({ event_id: room.id }) },
      events: {
        gates: async () => room.gates,
        hosts: async () => {
          throw new Error("无需读取主办资料");
        },
      },
      cards,
    },
  );
  const { app } = createApp([module.register]);
  function get(board: string, user?: string) {
    return app.request("/api/events/" + room.id + "/activities/" + board + "/people", {
      headers: user ? { "X-Test-User": user } : {},
    });
  }
  return { get, cards };
}

const checkin_ref = expect.stringMatching(/^[A-F0-9]{4}-[A-F0-9]{4}(?:-\d+)?$/);

it("签到名单核对登录和本场权限，只给当次可选成员的操作编号、昵称和核对号，不缓存", async () => {
  const { id } = await room.checkin();
  const { get, cards } = route();
  expect((await get(id)).status).toBe(401);
  expect((await get(id, outsider)).status).toBe(404);
  expect((await get(id, guest)).status).toBe(403);
  expect((await get("invalid", staff)).status).toBe(404);
  expect(cards).not.toHaveBeenCalled();
  const response = await get(id, staff);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({
    self_id: staff,
    items: [
      { user_id: staff, display_name: "沈图", checkin_ref },
      { user_id: guest, display_name: "陆禾", checkin_ref },
    ],
  });
  expect(cards).toHaveBeenCalledWith([admin, staff, guest, peer]);
  room.members.delete(guest);
  expect(await (await get(id, owner)).json()).toEqual({
    self_id: owner,
    items: [{ user_id: staff, display_name: "沈图", checkin_ref }],
  });
});

it("同名者的核对号与本人一致，名单顺序或搜索不影响重号区分", async () => {
  const { id } = await room.checkin();
  const { items } = await people(id);
  const namesakes = items.filter((person) => person.display_name === "沈图");
  expect(namesakes).toHaveLength(3);
  expect(new Set(namesakes.map((person) => person.checkin_ref)).size).toBe(3);
  const selected = namesakes.find((person) => person.user_id === peer)!;
  const mine = await room.view(peer, id);
  expect(mine).toEqual({
    session_label: "整场活动",
    checkin_ref: selected.checkin_ref,
    checked_in_at: null,
    source: null,
  });
  expect(await room.view(owner, id)).not.toHaveProperty("checkin_ref");
  expect(JSON.stringify(items)).not.toContain(room.admissions.get(peer)!);
  const same = new Map([
    ["b", "1234-ABCD"],
    ["a", "1234-ABCD"],
  ]);
  expect(allocateReferences(same)).toEqual(
    new Map([
      ["a", "1234-ABCD-1"],
      ["b", "1234-ABCD-2"],
    ]),
  );
  expect(allocateReferences(new Map([...same].reverse()))).toEqual(allocateReferences(same));
});

it("核对号不授予补签权限，同名误选或退场后重入必须重新核对", async () => {
  const { id } = await room.checkin();
  const reference = async (target: string) =>
    (await people(id)).items.find((p) => p.user_id === target)!.checkin_ref!;
  const old = await reference(peer);
  const mark = (actor: string, checkin_ref: string) =>
    room.act(actor, id, "mark", { user_id: peer, present: true, checkin_ref });
  await expect(mark(guest, old)).rejects.toMatchObject(denied);
  await expect(mark(staff, await reference(admin))).rejects.toMatchObject(conflict);
  await mark(staff, old);
  room.admissions.set(peer, randomUUID());
  const fresh = await reference(peer);
  expect(fresh).not.toBe(old);
  await expect(mark(staff, old)).rejects.toMatchObject(conflict);
  expect(await room.view(peer, id)).toMatchObject({ checked_in_at: null });
  await mark(staff, fresh);
  expect(await room.view(peer, id)).toMatchObject({ source: "staff", checkin_ref: fresh });
  const report = await room.service.report(owner, room.id);
  expect(JSON.stringify(report)).not.toContain(fresh);
});

it("工作人员权限不跨场、不跨板块，管理员也必须有现场权限，撤权后不能再取名单", async () => {
  const { id } = await room.checkin();
  await expect(people((await conference(db).checkin()).id)).rejects.toMatchObject(missing);
  await expect(people((await room.schedule()).id)).rejects.toMatchObject(missing);
  await expect(people(id)).resolves.toHaveProperty("self_id", staff);
  const roster = vi.spyOn(room.signups, "roster");
  const standing = vi.spyOn(room.signups, "standing");
  standing.mockResolvedValue({ standing: { role: "member", onsite: false, participant: true } });
  await expect(people(id)).rejects.toMatchObject(denied);
  standing.mockResolvedValue({ standing: { role: "organizer", onsite: false, participant: true } });
  await expect(people(id, admin)).rejects.toMatchObject(denied);
  expect(roster).not.toHaveBeenCalled();
});

it("签到允许选自己，任务确认排除本人，均排除未入场、已移出、缺少本次入场编号的人", async () => {
  const checkin = await room.checkin();
  const tasks = await room.service.create(owner, room.id, { kind: "tasks", config });
  room.members.delete(guest);
  room.admissions.delete(peer);
  const attendee = { user_id: admin, display_name: "沈图" };
  const helper = { user_id: staff, display_name: "沈图" };
  expect((await people(checkin.id)).items).toEqual([
    { ...attendee, checkin_ref },
    { ...helper, checkin_ref },
  ]);
  expect(await people(tasks.id)).toEqual({ items: [attendee], self_id: staff });
  expect(await people(tasks.id, admin)).toEqual({ items: [helper], self_id: admin });
  await expect(people(tasks.id, peer)).rejects.toMatchObject(denied);
  await expect(
    room.act(staff, tasks.id, "mark", {
      task_id: bridgeTasks.manual.id,
      user_id: staff,
      done: true,
    }),
  ).rejects.toMatchObject(denied);
  room.members.delete(staff);
  await expect(people(checkin.id)).rejects.toMatchObject(missing);
  await expect(people(tasks.id)).rejects.toMatchObject(missing);
});

it("没有有效场次、日程已关、任务为空时不泄露名单，日程关后仍允许管理者补录", async () => {
  const schedule = await room.schedule();
  const pending = await room.checkin(schedule.id);
  const connected = await room.checkin(schedule.id, drawing.id);
  const tasks = await room.service.create(owner, room.id, { kind: "tasks" });
  await expect(people(tasks.id)).rejects.toMatchObject(conflict);
  await expect(people(pending.id, owner)).rejects.toMatchObject(conflict);
  await room.service.update(admin, room.id, schedule.id, {
    version: schedule.version,
    open: false,
  });
  await expect(people(connected.id)).rejects.toMatchObject(conflict);
  await expect(people(connected.id, admin)).resolves.toHaveProperty("self_id", admin);
  expect(await room.view(guest, connected.id)).not.toHaveProperty("session_label");
  expect(await room.view(admin, connected.id)).toHaveProperty(
    "session_label",
    "甲场 · 手绘图谱 · 东厅",
  );
});

it("改期后停用现场名单，只有管理者仍能用原核对号撤销当前入场的记录", async () => {
  const board = await room.checkin();
  const candidate = (await people(board.id)).items.find((p) => p.user_id === peer)!;
  await room.mark(staff, board.id, peer);
  const record = { user_id: peer, checkin_ref: candidate.checkin_ref };
  const opens_at = new Date(opensAt + 3000).toISOString();
  await room.service.update(owner, room.id, board.id, {
    version: board.version,
    config: { item_id: null, opens_at },
  });
  await expect(people(board.id, owner)).rejects.toMatchObject(conflict);
  expect(await room.view(owner, board.id)).toMatchObject({ present: [record] });
  const helpers = await room.view(staff, board.id);
  expect(JSON.stringify(helpers)).not.toContain(candidate.checkin_ref!);
  await room.act(owner, board.id, "mark", { ...record, present: false });
  expect(await room.view(owner, board.id)).toMatchObject({ present: [] });
});

it.each(["checkin", "tasks"] as const)(
  "%s 未到时间、手动关闭、结束、撤下时按补录权限裁剪",
  async (kind) => {
    const opens_at = new Date(opensAt + 1000).toISOString();
    const board = await room.service.create(owner, room.id, {
      kind,
      config: kind === "tasks" ? { ...config, opens_at } : { item_id: null, opens_at },
    });
    await expect(people(board.id)).rejects.toMatchObject(conflict);
    await expect(people(board.id, admin)).rejects.toMatchObject(conflict);
    room.time.millis += 1000;
    await expect(people(board.id)).resolves.toHaveProperty("self_id", staff);
    room.time.millis = endsAt;
    await expect(people(board.id)).rejects.toMatchObject(conflict);
    await expect(people(board.id, owner)).resolves.toHaveProperty("self_id", owner);
    room.time.millis--;
    await room.service.update(owner, room.id, board.id, { version: board.version, open: false });
    await expect(people(board.id)).rejects.toMatchObject(conflict);
    await expect(people(board.id, admin)).resolves.toHaveProperty("self_id", admin);
    room.gates.events = [];
    await expect(people(board.id, owner)).rejects.toMatchObject(missing);
  },
);

it("打卡单独截止时立即停给工作人员，管理员仍能替他人补录", async () => {
  const closes_at = new Date(opensAt + 1000).toISOString();
  const board = await room.service.create(owner, room.id, {
    kind: "tasks",
    config: { ...config, closes_at },
  });
  room.time.millis += 1000;
  await expect(people(board.id)).rejects.toMatchObject(conflict);
  const target = { task_id: bridgeTasks.manual.id, user_id: guest, done: true };
  await expect(room.act(staff, board.id, "mark", target)).rejects.toMatchObject(conflict);
  expect((await people(board.id, admin)).items).toContainEqual({
    user_id: guest,
    display_name: "陆禾",
  });
  await room.act(admin, board.id, "mark", target);
});
