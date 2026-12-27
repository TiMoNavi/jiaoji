import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { recheckPair, snapshotFor } from "../src/evidence";
import { needs, pairInput } from "./fixtures/evidence-input";
import { mutualPairs } from "./fixtures/mutual-pairs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { modelCalls, recommendationLog } from "../src/db";
import {
  createJournal,
  directionKey,
  eraseEventJournal,
  eraseUserJournal,
  type JournalEntry,
} from "../src/journal/index";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const now = new Date("2027-02-14T02:00:00Z");
const journal = () => createJournal(db, () => now);
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => {
  await database.pg.close();
});

function row(
  eventId: string = randomUUID(),
  viewerId: string = randomUUID(),
  targetId: string = randomUUID(),
): JournalEntry {
  return {
    eventId,
    viewerId,
    targetId,
    viewerAdmissionId: randomUUID(),
    targetAdmissionId: randomUUID(),
    surface: "discover",
    phaseId: "pitch",
    phaseVersion: 2,
    directionKey: directionKey("展览动线设计", 2),
    snapshot: {
      eventId,
      viewer: { user_id: viewerId, pub_no: 1, needs: [{ id: randomUUID(), version: 1 }] },
      candidate: { user_id: targetId, pub_no: 3, needs: [] },
      revision: directionKey("需要演示支持", "展览导览项目"),
    },
  };
}
function sameBatch(first: JournalEntry) {
  return { ...row(first.eventId, first.viewerId), viewerAdmissionId: first.viewerAdmissionId };
}

it("批量保存只记实际展示，按输入顺序返回。按本人和活动找回，不能查别人或跨场", async () => {
  const api = journal(),
    first = row(),
    second = sameBatch(first);
  expect(await api.save([])).toEqual([]);
  const picks = await api.save([first, second]);
  expect(picks.map((p) => p.targetId)).toEqual([first.targetId, second.targetId]);
  const id = picks[0]!.recommendationId;
  expect(id).not.toBe(picks[1]!.recommendationId);
  const read = await api.read(first.viewerId, first.eventId, id);
  expect(read).toMatchObject({ ...first, createdAt: now, reaction: null, sessionId: null });
  expect(await api.read(first.targetId, first.eventId, id)).toBeNull();
  expect(await api.read(first.viewerId, randomUUID(), id)).toBeNull();
  expect(JSON.stringify(read)).not.toMatch(/展览|演示|动线/);
});

it("同一个编号可以重试，不能重绑目标。批次冲突不留下部分记录", async () => {
  const api = journal();
  const input = { ...row(), recommendationId: randomUUID() };
  await Promise.all([api.save([input]), api.save([input])]);
  const rows = () =>
    db.select().from(recommendationLog).where(eq(recommendationLog.eventId, input.eventId));
  expect(await rows()).toHaveLength(1);
  const changed = { ...sameBatch(input), recommendationId: input.recommendationId };
  await expect(api.save([sameBatch(input), changed])).rejects.toMatchObject({ code: "conflict" });
  expect(await rows()).toHaveLength(1);
  await expect(api.save([input, { ...input, recommendationId: randomUUID() }])).rejects.toThrow();
  expect(await rows()).toHaveLength(1);
});

it("拒绝越界快照、混入需要原文或模型理由、自由文本方向、伪造会话字段", async () => {
  const api = journal(),
    entry = row();
  const snapshot = entry.snapshot;
  const bad = [
    { ...entry, reason: "仅用于隐私测试的虚构理由" },
    { ...entry, viewerId: entry.targetId },
    { ...entry, snapshot: { ...snapshot, eventId: randomUUID() } },
    {
      ...entry,
      snapshot: { ...snapshot, candidate: { ...snapshot.candidate, user_id: randomUUID() } },
    },
    {
      ...entry,
      snapshot: {
        ...snapshot,
        viewer: { ...snapshot.viewer, needs: [{ ...snapshot.viewer.needs[0]!, text: "私密原文" }] },
      },
    },
    { ...entry, snapshot: { ...snapshot, revision: "长期求购展览设备" } },
    { ...entry, directionKey: "想找帮手" },
    { ...entry, phaseId: "活动自由标题" },
    { ...entry, surface: "dialogue" as const, sessionId: "把问题存成会话编号" },
    { ...entry, surface: "dialogue" as const },
    { ...entry, surface: "team" as const, teamId: randomUUID() },
    { ...entry, sessionId: randomUUID() },
  ];
  for (const input of bad) {
    await expect(api.save([input])).rejects.toMatchObject({ code: "validation_failed" });
  }
  expect(
    await db.select().from(recommendationLog).where(eq(recommendationLog.eventId, entry.eventId)),
  ).toEqual([]);
});

it("对话只按本场本人会话查，跨轮次同毫秒仍按真实展示顺序，队伍来源可复查", async () => {
  const api = journal(),
    entry = row(),
    sessionId = randomUUID();
  const dialogue = { ...entry, surface: "dialogue" as const, sessionId };
  const picks = await api.save([dialogue, { ...sameBatch(entry), surface: "dialogue", sessionId }]);
  const again = await api.save([dialogue]);
  await api.save([{ ...dialogue, sessionId: randomUUID() }]);
  const team = {
    ...entry,
    surface: "team" as const,
    teamId: randomUUID(),
    teamBoardId: randomUUID(),
    phaseId: null,
  };
  const [shown] = await api.save([team]);
  expect(await api.read(entry.viewerId, entry.eventId, shown!.recommendationId)).toMatchObject(
    team,
  );
  expect(await api.session(entry.viewerId, entry.eventId, sessionId)).toEqual([...picks, ...again]);
  expect(await api.session(entry.targetId, entry.eventId, sessionId)).toEqual([]);
  expect(await api.session(entry.viewerId, randomUUID(), sessionId)).toEqual([]);
});

it("已认识跨方向排除，跳过只管本轮，想认识只记反应；不能代答或跨活动改", async () => {
  const api = journal(),
    entry = row();
  const { eventId, viewerId } = entry;
  const [one, two, three] = await api.save([entry, sameBatch(entry), sameBatch(entry)]);
  const other = directionKey("展览动线设计", 3);
  expect(entry.directionKey).not.toEqual(other);
  const excluded = (key: string) => api.excluded(viewerId, eventId, key);
  expect(await excluded(entry.directionKey)).toEqual(new Set());
  expect(await api.react(entry.targetId, eventId, one!.recommendationId, "known")).toBeNull();
  expect(await api.react(viewerId, randomUUID(), one!.recommendationId, "known")).toBeNull();
  await api.react(viewerId, eventId, one!.recommendationId, "known");
  await api.react(viewerId, eventId, two!.recommendationId, "skip");
  await api.react(viewerId, eventId, three!.recommendationId, "interested");
  expect(await excluded(entry.directionKey)).toEqual(new Set([one!.targetId, two!.targetId]));
  expect(await excluded(other)).toEqual(new Set([one!.targetId]));
  expect(await api.excluded(entry.targetId, eventId, other)).toEqual(new Set());
  expect(await api.excluded(viewerId, randomUUID(), entry.directionKey)).toEqual(new Set());
  expect((await api.read(viewerId, eventId, three!.recommendationId))?.reaction).toBe("interested");
  expect((await api.react(viewerId, eventId, one!.recommendationId, "skip"))?.reaction).toBe(
    "known",
  );
  await expect(
    api.react(viewerId, eventId, two!.recommendationId, "invented" as "skip"),
  ).rejects.toThrow();
});

it("模型调用独立计数。缺失用量也记一次，缺少的 token 不猜，同一次重试不重记", async () => {
  const api = journal(),
    eventId = randomUUID(),
    userId = randomUUID();
  const call = { eventId, userId, callId: randomUUID(), prompt: 12, completion: 7 };
  await Promise.all([api.recordUsage(call), api.recordUsage(call)]);
  await api.recordUsage({ eventId, userId });
  await api.recordUsage({ eventId, userId, prompt: 5 });
  await api.recordUsage({ eventId: randomUUID(), userId, prompt: 2, completion: 0 });
  await api.recordUsage({ eventId, userId: randomUUID(), prompt: 1, completion: 9 });
  expect(await api.usage(userId, eventId)).toEqual({
    calls: 3,
    prompt: 17,
    completion: 7,
    totalTokens: 24,
    missing: 2,
  });
  expect(await api.usage(userId)).toEqual({
    calls: 4,
    prompt: 19,
    completion: 7,
    totalTokens: 26,
    missing: 2,
  });
  await expect(api.recordUsage({ ...call, prompt: 14 })).rejects.toMatchObject({
    code: "conflict",
  });
  await expect(api.recordUsage({ userId, eventId, completion: -1 })).rejects.toThrow();
  const unsafe = { userId, eventId, text: "一段不该入库的聊天内容" };
  await expect(api.recordUsage(unsafe)).rejects.toThrow();
  expect(await db.select().from(modelCalls).where(eq(modelCalls.userId, userId))).toHaveLength(4);
});

it("按人清除本人看过和本人作为目标的记录，事务回滚不留半份；按场不误删其他活动", async () => {
  const api = journal(),
    one = row();
  const { eventId, viewerId, targetId } = one;
  const two = row(eventId, targetId, viewerId),
    three = row(eventId, targetId),
    other = row(randomUUID(), targetId);
  const save = async (entry: JournalEntry) => (await api.save([entry]))[0]!;
  const a = await save(one),
    b = await save(two),
    c = await save(three),
    d = await save(other);
  for (const entry of [one, two, other])
    await api.recordUsage({ userId: entry.viewerId, eventId: entry.eventId });
  await expect(
    db.transaction(async (tx) => {
      await eraseUserJournal(tx, viewerId);
      throw Error("rollback");
    }),
  ).rejects.toThrow("rollback");
  expect(await api.read(viewerId, eventId, a.recommendationId)).toEqual(a);
  await db.transaction((tx) => eraseUserJournal(tx, viewerId));
  await db.transaction((tx) => eraseUserJournal(tx, viewerId));
  expect(await api.read(viewerId, eventId, a.recommendationId)).toBeNull();
  expect(await api.read(targetId, eventId, b.recommendationId)).toBeNull();
  expect(await api.read(targetId, eventId, c.recommendationId)).toEqual(c);
  expect((await api.usage(viewerId)).calls).toBe(0);
  await db.transaction((tx) => eraseEventJournal(tx, eventId));
  expect(await api.read(targetId, eventId, c.recommendationId)).toBeNull();
  expect(await api.read(targetId, other.eventId, d.recommendationId)).toEqual(d);
  expect((await api.usage(targetId)).calls).toBe(1);
});

it("实际证据快照往返后可重新验证，保留反应但不保留提问、理由或私密需要", async () => {
  const api = journal();
  const pair = pairInput(mutualPairs[0]!);
  pair.intent = "核对室内定位的未发布细节";
  pair.viewer.needs = needs("私密会场的室内定位", true);
  pair.candidate.needs = needs("私密的路线图制图流程", true);
  const snapshot = snapshotFor(pair)!;
  const { eventId, viewer, candidate } = snapshot;
  const recommendationId = randomUUID();
  const entry = {
    ...row(eventId, viewer.user_id, candidate.user_id),
    recommendationId,
    snapshot,
    directionKey: directionKey(pair.intent),
  };
  await api.save([entry]);
  await api.react(viewer.user_id, eventId, recommendationId, "interested");
  const [replay] = await api.save([entry]);
  expect(replay!.reaction).toBe("interested");
  const prior = await api.read(viewer.user_id, eventId, recommendationId);
  expect(JSON.stringify(prior)).not.toMatch(/未发布|定位|私密|路线图|reason/);
  expect(recheckPair(pair, prior!.snapshot)).not.toBeNull();
  pair.viewer.needs.rank[0]!.version++;
  expect(recheckPair(pair, prior!.snapshot)).toBeNull();
});

async function dialogueBatch() {
  const api = journal();
  const base = row();
  const sessionId = randomUUID();
  const { viewerId, eventId, viewerAdmissionId, directionKey } = base;
  const rows = await api.save(
    [base, sameBatch(base)].map((item) => ({
      ...item,
      surface: "dialogue",
      sessionId,
      directionKey,
    })),
  );
  const targets = rows.map(({ targetId, targetAdmissionId, recommendationId }) => ({
    targetId,
    targetAdmissionId,
    recommendationId,
  }));
  const input = {
    viewerId,
    viewerAdmissionId,
    eventId,
    sessionId,
    directionKey,
    targets,
    reaction: "interested" as const,
  };
  const reactions = async () =>
    (await api.session(viewerId, eventId, sessionId)).map((item) => item.reaction);
  return { api, input, reactions };
}

it("反馈整批同成同败，任一编号、对象或当前入场不符时其余人的卡也不写", async () => {
  const { api, input, reactions } = await dialogueBatch();
  const [first, second] = input.targets;
  for (const mismatch of [
    { recommendationId: randomUUID() },
    { targetId: randomUUID() },
    { targetAdmissionId: randomUUID() },
    { recommendationId: first!.recommendationId },
  ]) {
    const targets = [first!, { ...second!, ...mismatch }];
    await expect(api.reactDialogue({ ...input, targets })).rejects.toMatchObject({
      code: "conflict",
    });
    expect(await reactions()).toEqual([null, null]);
  }
  await api.reactDialogue(input);
  expect(await reactions()).toEqual(["interested", "interested"]);
});

it("批量反馈绑定对话、方向、活动、本人和本次入场，重复写不会覆盖已认识", async () => {
  const { api, input, reactions } = await dialogueBatch();
  for (const mismatch of [
    { sessionId: randomUUID() },
    { viewerId: randomUUID() },
    { viewerAdmissionId: randomUUID() },
    { eventId: randomUUID() },
    { directionKey: directionKey("另一方向") },
  ]) {
    await expect(api.reactDialogue({ ...input, ...mismatch })).rejects.toMatchObject({
      code: "conflict",
    });
  }
  expect(await reactions()).toEqual([null, null]);
  await api.reactDialogue({ ...input, reaction: "known" });
  await api.reactDialogue({ ...input, reaction: "skip" });
  expect(await reactions()).toEqual(["known", "known"]);
});
