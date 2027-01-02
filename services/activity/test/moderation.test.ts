import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { and, eq } from "drizzle-orm";
import { createTestDb } from "@jiaoji/db/testing";
import { ContentReport, ContentReportPage } from "@jiaoji/schema";
import { activities, contentReports } from "../src/db";
import { authorize, confirmAccess, type Moderation } from "../src/moderation/records";
import { decide as resolve } from "../src/moderation/decision";
import { submit as reportContent } from "../src/moderation/submit";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  decision,
  makeProject,
  makeTeam,
  moderationRoom,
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

async function expectNotice(room: ReturnType<typeof moderationRoom>, id: string, reporter: string) {
  expect(await room.messages()).toEqual([
    {
      kind: "report_result",
      event_id: room.id,
      target_id: id,
      version: 2,
      recipient_ids: [reporter],
      occurred_at: room.now.toISOString(),
    },
  ]);
}

it.each(["team", "project"] as const)(
  "举报 %s 后可保留，仅本人和本场管理者能查看记录",
  async (kind) => {
    const room = moderationRoom(db);
    const { reporter, other, host, staff, submit, send, decide } = room;
    const input = kind === "team" ? await makeTeam(room) : (await makeProject(room)).input;
    const record = await submit(reporter, input);
    expect(record).toMatchObject({
      status: "pending",
      version: 1,
      resolved_at: null,
      target_id: input.target_id,
    });
    expect(await submit(reporter, input)).toEqual(record);
    await send(reporter, "", 409, { ...input, reason: "harassment" });
    await send(reporter, "", 409, { ...input, request_id: randomUUID() });
    const path = "/" + record.id;
    await send(other, path, 404);
    await send(other, "?scope=manage", 403);
    await send(staff, path + "/decision", 403, decision("keep"));
    expect(ContentReport.parse(await send(host, path, 200))).toEqual(record);
    const keep = decision("keep");
    const result = await decide(host, record.id, keep);
    expect(result).toMatchObject({
      status: "kept",
      version: 2,
      resolved_at: room.now.toISOString(),
    });
    expect(await decide(host, record.id, keep)).toEqual(result);
    expect(await submit(reporter, input)).toEqual(result);
    await send(host, path + "/decision", 409, { ...keep, decision: "hide" });
    await send(room.admin, path + "/decision", 409, keep);
    await expectNotice(room, record.id, reporter);
    expect(JSON.stringify(await room.view(other, input.activity_id))).toContain(input.target_id);
  },
);

it("只接受本场可见的队伍和项目，不接收广场或额外正文", async () => {
  const room = moderationRoom(db);
  const foreign = moderationRoom(db);
  const input = await makeTeam(room);
  const { reporter, send } = room;
  await send(randomUUID(), "", 403, input);
  await send(reporter, "", 422, {
    target_kind: "post",
    target_id: randomUUID(),
    request_id: randomUUID(),
    reason: "advertising",
  });
  await send(reporter, "", 422, { ...input, text: "不应收集的额外正文" });
  await send(reporter, "", 404, { ...input, target_kind: "project" });
  await send(reporter, "", 404, { ...input, target_id: randomUUID() });
  await foreign.send(foreign.reporter, "", 404, input);
  await send(reporter, "?scope=other", 422);
  await send(reporter, "?cursor=" + randomUUID(), 404);
  const saved = await room.submit(reporter, input);
  await foreign.send(foreign.host, "/" + saved.id, 404);
  await foreign.send(foreign.host, "/" + saved.id + "/decision", 404, decision("hide"));
  room.gate.status = "draft";
  await send(reporter, "/" + saved.id, 404);
});

it("同一目标的多人举报并发撤下，只处置一次并逐人通知", async () => {
  const room = moderationRoom(db);
  const { reporter, other, admin, host, submit, send, decide } = room;
  const input = await makeTeam(room);
  const [first, duplicate] = await Promise.all([submit(reporter, input), submit(reporter, input)]);
  expect(first).toEqual(duplicate);
  const second = await submit(other, { ...input, request_id: randomUUID() });
  const onlyMine = ContentReportPage.parse(await send(reporter, "", 200));
  expect(onlyMine.items).toEqual([first]);
  expect(ContentReportPage.parse(await send(admin, "?scope=manage", 200)).items).toHaveLength(2);
  const path = "/" + first.id + "/decision";
  const hide = decision("hide");
  await send(admin, path, 409, { ...hide, version: 3 });
  const answers = await Promise.all([decide(admin, first.id, hide), decide(admin, first.id, hide)]);
  expect(answers[0]).toEqual(answers[1]);
  expect(answers[0]).toMatchObject({ status: "hidden", version: 2 });
  expect(ContentReport.parse(await send(other, "/" + second.id, 200)).status).toBe("hidden");
  await send(host, "/" + second.id + "/decision", 409, decision("keep"));
  await send(other, "", 404, { ...input, request_id: randomUUID() });
  const messages = await room.messages();
  expect(messages).toHaveLength(2);
  for (const [record, who] of [
    [first, reporter],
    [second, other],
  ] as const) {
    expect(messages).toContainEqual({
      kind: "report_result",
      event_id: room.id,
      target_id: record.id,
      version: 2,
      recipient_ids: [who],
      occurred_at: room.now.toISOString(),
    });
  }
});

it("举报不可指向成员已全部离场的项目或已解散的队伍", async () => {
  const room = moderationRoom(db);
  const input = await makeTeam(room);
  const project = (await makeProject(room)).input;
  expect(await room.submit(room.other, input)).toMatchObject({ status: "pending" });
  await room.act(room.leader, input.activity_id, "disband", { team_id: input.target_id });
  await room.send(room.reporter, "", 404, input);
  room.roles.delete(room.leader);
  await room.send(room.reporter, "", 404, project);
  expect(await room.messages()).toHaveLength(0);
});

it("处置请求号不能跨记录复用，保留不会替别人结案", async () => {
  const room = moderationRoom(db);
  const team = await makeTeam(room);
  const first = await room.submit(room.reporter, team);
  const second = await room.submit(room.other, report("team", team.activity_id, team.target_id));
  const keep = decision("keep");
  await room.decide(room.host, first.id, keep);
  await room.send(room.host, "/" + second.id + "/decision", 409, keep);
  expect(ContentReport.parse(await room.send(room.other, "/" + second.id, 200)).status).toBe(
    "pending",
  );
});

it("同一时刻的举报按编号翻页，不能借用别人或管理列表的游标", async () => {
  const room = moderationRoom(db);
  const input = await makeTeam(room);
  const sent = await room.submit(room.reporter, input);
  const rows = Array.from({ length: 52 }, () => ({
    id: randomUUID(),
    eventId: room.id,
    activityId: input.activity_id,
    reporterId: room.other,
    targetKind: "team" as const,
    targetId: randomUUID(),
    requestId: randomUUID(),
    reason: "advertising" as const,
    createdAt: room.now,
  }));
  await db.insert(contentReports).values(rows);
  const sorted = rows
    .map((row) => row.id)
    .sort()
    .reverse();
  const page = async (suffix: string) =>
    ContentReportPage.parse(await room.send(room.other, suffix, 200));
  const first = await page("?scope=mine");
  expect(first.items.map((row) => row.id)).toEqual(sorted.slice(0, 50));
  expect(first.next_cursor).toEqual(sorted[49]);
  const last = await page("?cursor=" + first.next_cursor);
  expect(last.items.map((row) => row.id)).toEqual(sorted.slice(50));
  expect(last.next_cursor).toBeNull();
  await room.send(room.other, "?cursor=" + sent.id, 404);
  await room.send(room.host, "?scope=mine&cursor=" + sent.id, 404);
  await room.send(room.host, "?scope=manage&scope=mine", 422);
});

async function signals(room: Room) {
  const rows = await db
    .select()
    .from(outbox)
    .where(and(eq(outbox.topic, "event.reports.changed"), eq(outbox.key, room.id)));
  return rows.map((row) => row.payload);
}

function lockedRoom(room: Room, onLock: () => void): Moderation {
  return {
    db,
    clock: () => room.now,
    signups: room.signups,
    events: {
      gates: async () => ({ events: [room.gate] }),
      lockedGate: async () => {
        onLock();
        return room.gate;
      },
    },
  };
}

it.each(["team", "project"] as const)(
  "提交和处理 %s 各提醒一次，合并撤下和重放不多发",
  async (kind) => {
    const room = moderationRoom(db);
    const input = kind === "team" ? await makeTeam(room) : (await makeProject(room)).input;
    const first = await room.submit(room.reporter, input);
    expect(await room.submit(room.reporter, input)).toEqual(first);
    const event = { event_id: room.id };
    expect(await signals(room)).toEqual([event]);
    await room.submit(room.other, { ...input, request_id: randomUUID() });
    const action = decision(kind === "team" ? "hide" : "keep");
    const done = await room.decide(room.admin, first.id, action);
    expect(await room.decide(room.admin, first.id, action)).toEqual(done);
    expect(await signals(room)).toEqual([event, event, event]);
    expect(await room.messages()).toHaveLength(kind === "team" ? 2 : 1);
  },
);

it.each(["移出", "重入", "作者重入", "活动取消"])(
  "等待场次锁时%s，现场举报按本次入场和当前作品核对",
  async (change) => {
    const room = moderationRoom(db);
    const { input } = await makeProject(room);
    const runtime = lockedRoom(room, () => {
      if (change === "移出") room.roles.delete(room.reporter);
      if (change === "重入") room.roles.set(room.reporter, randomUUID());
      if (change === "作者重入") room.roles.set(room.leader, randomUUID());
      if (change === "活动取消") room.gate.status = "cancelled";
    });
    const before = await authorize(runtime, room.id, room.reporter);
    const code = change === "移出" || change === "重入" ? "forbidden" : "not_found";
    await expect(reportContent(runtime, before, input)).rejects.toMatchObject({ code });
    expect(await signals(room)).toEqual([]);
    expect(await room.messages()).toEqual([]);
  },
);

it("管理员在等锁时被撤权，不能处理，也不能接收刚才查到的举报详情", async () => {
  const room = moderationRoom(db);
  const first = await room.submit(room.reporter, await makeTeam(room));
  let revoked = false;
  const runtime = lockedRoom(room, () => {
    revoked = true;
  });
  runtime.signups = {
    ...room.signups,
    standing: async (input, tx) => {
      const { standing } = await room.signups.standing(input, tx);
      if (standing && revoked) standing.role = "member";
      return { standing };
    },
  };
  const before = await authorize(runtime, room.id, room.admin);
  await expect(resolve(runtime, before, first.id, decision("hide"))).rejects.toMatchObject({
    code: "forbidden",
  });
  await expect(confirmAccess(runtime, before)).rejects.toMatchObject({ code: "forbidden" });
  expect(await room.send(room.reporter, "/" + first.id, 200)).toEqual(first);
  expect(await signals(room)).toEqual([{ event_id: room.id }]);
  expect(await room.messages()).toEqual([]);
});

it("尚未开放、已关闭和配置失效的作品不能凭旧编号举报", async () => {
  const room = moderationRoom(db);
  const { input } = await makeProject(room);
  for (const patch of [
    { open: true, config: { opens_at: "2030-06-15T00:00:00Z", closes_at: null } },
    { open: true, config: { closes_at: null, allow_solo: true } },
    { open: false, config: { closes_at: null } },
  ]) {
    await db.update(activities).set(patch).where(eq(activities.id, input.activity_id));
    await room.send(room.reporter, "", 404, input);
  }
  expect(await signals(room)).toEqual([]);
});

it("管理列表优先显示更早的未处理举报，个人列表仍按时间翻页", async () => {
  const room = moderationRoom(db);
  const input = await makeTeam(room);
  const pending = await room.submit(room.reporter, input);
  const newer = new Date(room.now.getTime() + 5000);
  await db.insert(contentReports).values(
    Array.from({ length: 51 }, () => ({
      eventId: room.id,
      reporterId: room.reporter,
      activityId: input.activity_id,
      targetId: randomUUID(),
      targetKind: "team" as const,
      requestId: randomUUID(),
      reason: "advertising" as const,
      status: "kept" as const,
      version: 2,
      createdAt: newer,
      resolvedAt: newer,
    })),
  );
  const page = async (suffix = "") =>
    ContentReportPage.parse(await room.send(room.admin, "?scope=manage" + suffix, 200));
  const first = await page();
  expect(first.items[0]).toEqual(pending);
  const second = await page("&cursor=" + first.next_cursor);
  expect(second.next_cursor).toBeNull();
  expect(new Set([...first.items, ...second.items].map((row) => row.id)).size).toBe(52);
  const resolved = await page("&cursor=" + pending.id);
  expect(resolved.items).toHaveLength(50);
  expect(resolved.items.every((row) => row.status === "kept")).toBe(true);
  const mine = ContentReportPage.parse(await room.send(room.reporter, "", 200));
  expect(mine.items.every((row) => row.status === "kept")).toBe(true);
});
