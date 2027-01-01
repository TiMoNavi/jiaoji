import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import type { EventTemplateId } from "@jiaoji/schema";
import { createActivityApi } from "../src/public";
import {
  admin,
  conference,
  drawing,
  endsAt,
  guest,
  opensAt,
  owner,
  peer,
} from "./fixtures/conference";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

function scene() {
  const room = conference(db);
  const api = createActivityApi(db, room.signups, room.service.report, {
    gates: async () => room.gates,
  });
  const read = (template_id: EventTemplateId | null = null) =>
    db.transaction((tx) =>
      api.recapFacts(tx, {
        id: room.id,
        starts_at: new Date(opensAt).toISOString(),
        ends_at: new Date(endsAt).toISOString(),
        template_id,
      }),
    );
  const close = (row: { id: string; version: number }) =>
    room.service.update(admin, room.id, row.id, { version: row.version, open: false });
  return { ...room, read, close };
}

it("只统计本场已发生的开放日程，时间以本场结束为界，只送出办完的环节名，不送讲者资料", async () => {
  const room = scene();
  await scene().schedule();
  await room.close(await room.schedule());
  const hour = 3600000;
  const item = (start: number) => ({
    ...drawing,
    id: randomUUID(),
    title: "不要进入回顾的标题",
    starts_at: new Date(start).toISOString(),
    ends_at: new Date(start + hour).toISOString(),
  });
  await room.schedule([
    drawing,
    item(opensAt - hour),
    item(endsAt - hour / 2),
    item(endsAt + hour),
  ]);
  expect(await room.read()).toEqual({
    sessions: 1,
    session_titles: [drawing.title],
    attendees: null,
    projects: 0,
  });
});

it("没开签到和开了零人分开，空分场不算。真实补签关掉后仍按本次入场去重", async () => {
  const room = scene();
  const empty = { sessions: 0, attendees: null, projects: 0 };
  expect(await room.read()).toEqual(empty);
  const first = await room.checkin();
  expect(await room.read("academic")).toEqual(empty);
  expect(await room.read()).toEqual({ ...empty, attendees: 0 });
  const second = await room.checkin();
  await room.mark(owner, first.id, peer);
  await room.close(await room.mark(owner, second.id, peer));
  await room.mark(owner, first.id, guest);
  expect((await room.read()).attendees).toBe(2);
  room.admissions.set(guest, randomUUID());
  await room.mark(owner, first.id, peer, false);
  expect((await room.read()).attendees).toBe(1);
  room.members.delete(peer);
  expect((await room.read()).attendees).toBe(0);
});

const work = { title: "桥下的光", summary: "作品说明", url: "" };

it("未开放、关闭、撤回、换入场轮次的作品不计数，可见作品只提供件数", async () => {
  const room = scene();
  const create = () =>
    room.service.create(admin, room.id, {
      kind: "board",
      config: { closes_at: null },
    });
  const visible = await create();
  const closed = await create();
  const future = await create();
  await room.close(await room.act(guest, closed.id, "submit", work));
  const submitted = await room.act(guest, future.id, "submit", work);
  await room.service.update(admin, room.id, future.id, {
    config: { opens_at: new Date(endsAt + 1000).toISOString(), closes_at: null },
    version: submitted.version,
  });
  const first = await room.act(guest, visible.id, "submit", work);
  if (first.kind !== "board") throw new Error("缺少作品");
  await room.act(peer, visible.id, "submit", work);
  expect(await room.read()).toEqual({ sessions: 0, attendees: null, projects: 2 });
  await room.act(guest, visible.id, "remove", { entry_id: first.data.entries[0]!.id });
  expect((await room.read()).projects).toBe(1);
  room.admissions.set(peer, randomUUID());
  expect((await room.read()).projects).toBe(0);
});
