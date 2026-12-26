import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ContentReport, ContentReportPage } from "@jiaoji/schema";
import { contentReports } from "../src/db";
import { afterAll, beforeAll, expect, it } from "vitest";
import { decision, makeProject, makeTeam, moderationRoom, report } from "./fixtures/moderation";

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
