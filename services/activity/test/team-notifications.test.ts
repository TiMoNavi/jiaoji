import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import { outbox, type Db } from "@jiaoji/db";
import { NotificationRequest } from "@jiaoji/schema";
import { activityActions } from "../src/db";
import { canOpenTeamNotification } from "../src/team/notifications";
import { eraseActivityData } from "../src/service";
import { listRows } from "../src/service/store";
import { teamRoom } from "./fixtures/team-room";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

async function messages(eventId: string) {
  const rows = await db
    .select({ payload: outbox.payload })
    .from(outbox)
    .where(and(eq(outbox.topic, "notification.requested"), eq(outbox.key, eventId)));
  return rows.map((row) => NotificationRequest.parse(row.payload));
}

it.each(["accept", "reject"] as const)(
  "队长收到一次申请，%s 后只有申请人收到结果，消息不含输入内容",
  async (action) => {
    const room = await teamRoom(db);
    const { eventId, leader, designer, guest, now, act, create, view } = room;
    const team_id = await create();
    const requestId = randomUUID();
    const input = { team_id, note: "我会提供一张室内图" };
    await act(designer, "apply", input, requestId);
    await act(designer, "apply", input, requestId);
    await act(designer, "apply", input);
    const sent = await messages(eventId);
    expect(sent).toHaveLength(1);
    const id = sent[0]!.target_id;
    const common = { event_id: eventId, occurred_at: now.toISOString(), target_id: id };
    expect(sent[0]).toEqual({
      ...common,
      kind: "team_request",
      recipient_ids: [leader],
      version: 1,
    });
    const person = (await view(leader)).teams[0]!.applicants![0]!;
    expect(person.application_id).toBe(id);
    expect((await view(designer)).teams[0]!.my_application).toEqual({ id, status: "pending" });
    const decision = { user_id: designer, team_id, application_id: id };
    const decisionId = randomUUID();
    await act(leader, action, decision, decisionId);
    await act(leader, action, decision, decisionId);
    const all = await messages(eventId);
    expect(all).toHaveLength(2);
    expect(all).toContainEqual({
      ...common,
      kind: "team_result",
      recipient_ids: [designer],
      version: 2,
    });
    const status = action === "accept" ? "accepted" : "rejected";
    expect((await view(designer)).teams[0]!.my_application).toEqual({ id, status });
    expect(JSON.stringify(await view(guest))).not.toContain(id);
  },
);

it("组队回执不复制申请说明和申请编号，处理回执只保留待清理的用户编号", async () => {
  const { activityId, eventId, leader, designer, act, create, apply } = await teamRoom(db);
  const team_id = await create();
  const note = "我能绘制会议路线";
  const entry = await apply(designer, team_id, note);
  const application_id = entry.teams[0]!.my_application!.id;
  const decision = { user_id: designer, team_id, application_id };
  const request = randomUUID();
  await act(leader, "accept", decision, request);
  await act(leader, "accept", decision, request);
  const receipts = await db
    .select({ action: activityActions.action, input: activityActions.input })
    .from(activityActions)
    .where(eq(activityActions.activityId, activityId))
    .orderBy(activityActions.action);
  expect(receipts).toEqual([
    { action: "accept", input: { user_id: designer } },
    { action: "apply", input: {} },
    { action: "create", input: {} },
  ]);
  const sent = await messages(eventId);
  expect(sent).toHaveLength(2);
  expect(sent.every((notice) => notice.target_id === application_id)).toBe(true);
  expect(JSON.stringify(sent)).not.toContain(note);
});

it("撤回后重申请是新目标。旧审批请求、越权和失效操作不写通知", async () => {
  const { leader, designer, guest, eventId, create, apply, act } = await teamRoom(db);
  const team_id = await create();
  await apply(designer, team_id);
  const [first] = await messages(eventId);
  await act(designer, "withdraw", { team_id });
  await apply(designer, team_id);
  const current = await messages(eventId);
  expect(current).toHaveLength(2);
  expect(new Set(current.map((entry) => entry.target_id)).size).toBe(2);
  const decision = { team_id, user_id: designer, application_id: first!.target_id };
  await expect(act(leader, "accept", decision)).rejects.toMatchObject({ code: "conflict" });
  await expect(act(guest, "reject", decision)).rejects.toMatchObject({ code: "forbidden" });
  expect(await messages(eventId)).toHaveLength(2);
});

it("并发同意最后一人时仅产生一份处理结果，失败者没有误报", async () => {
  const { eventId, designer, mapper, leader, create, apply, act, view } = await teamRoom(db, 2);
  const team_id = await create();
  await apply(designer, team_id);
  await apply(mapper, team_id);
  await Promise.allSettled(
    [designer, mapper].map((user_id) => act(leader, "accept", { team_id, user_id })),
  );
  const won = (await view(leader)).teams[0]!.members[1]!;
  const all = await messages(eventId);
  expect(all.filter((notice) => notice.kind === "team_request")).toHaveLength(2);
  const results = all.filter((notice) => notice.kind === "team_result");
  expect(results).toHaveLength(1);
  expect(results[0]?.recipient_ids).toEqual([won.user_id]);
});

it("同人被拒后重申请不允许旧客户端只按用户号处理，首次申请仍向前兼容", async () => {
  const { leader, designer, eventId, view, create, apply, act } = await teamRoom(db);
  const team_id = await create();
  await apply(designer, team_id);
  const legacy = { team_id, user_id: designer };
  const oldDecision = randomUUID();
  await act(leader, "reject", legacy, oldDecision);
  await apply(designer, team_id);
  const latest = (await view(leader)).teams[0]?.applicants?.[0]?.application_id;
  expect(latest).toBeTruthy();
  await act(leader, "reject", legacy, oldDecision);
  await expect(act(leader, "accept", legacy)).rejects.toMatchObject({ code: "conflict" });
  await expect(act(leader, "reject", legacy)).rejects.toMatchObject({ code: "conflict" });
  await act(leader, "accept", { ...legacy, application_id: latest });
  expect((await view(designer)).my_team_id).toBe(team_id);
  expect(await messages(eventId)).toHaveLength(4);
});

type Room = Awaited<ReturnType<typeof teamRoom>>;
function check(room: Room, notice: NotificationRequest, user_id: string) {
  const { event_id, kind, target_id, version } = notice;
  return canOpenTeamNotification(db, room.signups, { event_id, kind, target_id, version, user_id });
}

it("只有本队当前队长能打开未处理的申请，处理后仅本人查看结果", async () => {
  const room = await teamRoom(db);
  const { leader, designer, guest, host, eventId, create, apply, act, admissions } = room;
  const team_id = await create();
  await apply(designer, team_id);
  const request = (await messages(eventId))[0]!;
  expect(await check(room, request, leader)).toBe(true);
  for (const userId of [designer, host, guest]) {
    expect(await check(room, request, userId)).toBe(false);
  }
  expect(await check(room, { ...request, version: 3 }, leader)).toBe(false);
  await act(leader, "reject", { team_id, user_id: designer });
  const result = (await messages(eventId)).find((entry) => entry.kind === "team_result")!;
  expect(await check(room, request, leader)).toBe(false);
  expect(await check(room, result, designer)).toBe(true);
  expect(await check(room, result, leader)).toBe(false);
  expect(await check(room, result, guest)).toBe(false);
  admissions.set(designer, randomUUID());
  expect(await check(room, result, designer)).toBe(false);
});

it("撤回、关闭、解散和退出都使原目标失效，不能用其他活动替代", async () => {
  const room = await teamRoom(db);
  const other = await teamRoom(db);
  const { leader, designer, eventId, create, apply, act, configure, admissions } = room;
  const team_id = await create();
  await apply(designer, team_id);
  const request = (await messages(eventId))[0]!;
  expect(await check(other, { ...request, event_id: other.eventId }, other.leader)).toBe(false);
  await configure({ open: false });
  expect(await check(room, request, leader)).toBe(false);
  await configure({ open: true });
  await act(designer, "withdraw", { team_id });
  expect(await check(room, request, leader)).toBe(false);
  await apply(designer, team_id);
  const next = (await messages(eventId)).find((entry) => entry.target_id !== request.target_id)!;
  await act(leader, "disband", { team_id });
  expect(await check(room, next, leader)).toBe(false);
  admissions.delete(leader);
  expect(await check(room, next, leader)).toBe(false);
});

it("账号注销清掉已拒绝的申请凭据，原目标不再可用", async () => {
  const room = await teamRoom(db);
  const { designer, leader, eventId, create, apply, act } = room;
  const team_id = await create();
  await apply(designer, team_id);
  await act(leader, "reject", { team_id, user_id: designer });
  const result = (await messages(eventId)).find((entry) => entry.kind === "team_result")!;
  expect(await check(room, result, designer)).toBe(true);
  await eraseActivityData(db, designer);
  expect(await check(room, result, designer)).toBe(false);
  const rows = await listRows(db, eventId);
  expect(JSON.stringify(rows).includes(designer)).toBe(false);
  expect(JSON.stringify(rows).includes(result.target_id)).toBe(false);
});
