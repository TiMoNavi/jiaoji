import type { Db } from "@jiaoji/db";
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

it("现场名单走登录和本场权限，成功时只给当次可选成员的编号和昵称，不缓存", async () => {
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
      { user_id: staff, display_name: "沈图" },
      { user_id: guest, display_name: "陆禾" },
    ],
  });
  expect(cards).toHaveBeenCalledWith([admin, staff, guest, peer]);
  room.members.delete(guest);
  expect(await (await get(id, owner)).json()).toEqual({
    self_id: owner,
    items: [{ user_id: staff, display_name: "沈图" }],
  });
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
  expect((await people(checkin.id)).items).toEqual([attendee, helper]);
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
