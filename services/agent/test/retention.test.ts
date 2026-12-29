import { createHash, randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { AGENT_ROLE, roleStatements } from "@jiaoji/db/roles";
import { memoryRedis } from "./bound-event-fixture";
import { createAgentServiceApp } from "../src/main";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dueAt, end, fixture } from "./retention-fixture";
import { createAgentStore } from "../src/store";
import { createConversations } from "../src/public";
import { appendEvent } from "../src/replay";
import { delegateCurrentTurn } from "../src/gateway";

vi.mock("redis", () => ({ createClient: () => memoryRedis() }));
let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  for (const statement of roleStatements) await database.pg.exec(statement);
  await database.pg.exec(`SET ROLE ${AGENT_ROLE}`);
  db = database.db as unknown as Db;
}, 90000);
afterAll(async () => database?.pg.close());

it("结束恰满 30 天清本场找人，含软删和旧版状态；其他入口和别场保留", async () => {
  const f = fixture(db);
  const id = randomUUID();
  const old = await f.add(id, { old: true, soft: true });
  const current = await f.add(id, { expected: [randomUUID()] });
  const preserved = [await f.add(randomUUID())];
  for (const role of ["profile", "activity", "event"] as const) {
    preserved.push(await f.add(id, { role, expected: [randomUUID()] }));
  }
  f.page([id]);
  f.now.time = dueAt - 1;
  await f.job.sweep();
  await old.verify(false);
  await current.verify(false);
  f.now.time = dueAt;
  await f.job.sweep();
  await old.verify(true);
  await current.verify(true);
  for (const item of preserved) await item.verify(false);
  const before = f.forget.mock.calls.length;
  await f.job.sweep();
  expect(f.forget.mock.calls).toHaveLength(before);
  expect(await createAgentStore(db).owner(current.id)).toBeUndefined();
  expect(await createConversations(db).userTexts(current.id)).toEqual([]);
});

it("到期只按分页逐场复核，延期、草稿、缺场次均不得以旧清单为凭", async () => {
  const f = fixture(db);
  const [a, b, c, d, e] = Array.from({ length: 5 }, () => randomUUID()).sort() as [
    string,
    string,
    string,
    string,
    string,
  ];
  const keep = [await f.add(a), await f.add(b), await f.add(c)];
  const purge = [await f.add(d), await f.add(e)];
  f.page([a, b, c, d], "", true);
  f.page([e], d);
  f.gates.get(a)!.ends_at = new Date(Date.parse(end) + 1).toISOString();
  f.gates.get(b)!.status = "draft";
  f.gates.delete(c);
  await f.job.sweep();
  expect(f.calls).toEqual(["", d]);
  for (const item of keep) await item.verify(false);
  for (const item of purge) await item.verify(true);
});

it("缓存清理失败会回滚，下一轮接着处理，不重复清理已成功的场次", async () => {
  const f = fixture(db);
  const id = randomUUID();
  const record = await f.add(id);
  f.page([id]);
  f.settings.fail = true;
  await expect(f.job.sweep()).rejects.toThrow();
  await record.verify(false);
  f.settings.fail = false;
  await f.job.sweep();
  await record.verify(true);
});

it("分页中断可以重试，游标倒退拒绝继续", async () => {
  const f = fixture(db);
  const [a, b] = [randomUUID(), randomUUID()].sort() as [string, string];
  const kept = await f.add(b);
  f.page([a], "", true);
  await expect(f.job.sweep()).rejects.toThrow();
  f.page([a], a, true);
  await expect(f.job.sweep()).rejects.toThrow();
  await kept.verify(false);
  f.page([b], a);
  await f.job.sweep();
  await kept.verify(true);
});

it("注销只处理本人和确证涉及该人的找人记录，相同文字、其他候选与普通问答均保留", async () => {
  const f = fixture(db);
  const id = randomUUID(),
    owner = randomUUID(),
    person = randomUUID();
  const topic = "account.deletion_requested";
  const data = { user_id: person, requested_at: end };
  const linked = await f.add(id, { owner, expected: [randomUUID(), person.toUpperCase()] });
  const own = await f.add(id, { owner: person, role: "profile" });
  const keep = [
    await f.add(id, { owner, expected: [randomUUID()] }),
    await f.add(id, { owner, role: "activity", expected: [person] }),
  ];
  f.emit(topic, data);
  await f.job.poll();
  await linked.verify(false);
  await own.verify(false);
  f.deleting.add(person);
  const delivery = f.emit(topic, data);
  f.settings.fail = true;
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    await f.job.poll();
  } finally {
    errors.mockRestore();
  }
  expect(f.acknowledgements).not.toContain(delivery);
  await linked.verify(false);
  f.settings.fail = false;
  await f.job.poll();
  expect(f.acknowledgements).toContain(delivery);
  await linked.verify(true);
  await own.verify(true);
  const before = f.forget.mock.calls.length;
  f.emit(topic, data, delivery);
  f.emit(topic, data);
  await f.job.poll();
  expect(f.forget.mock.calls).toHaveLength(before);
  for (const item of keep) await item.verify(false);
});

it("已发布和草稿都不能提前解绑。确认删场后清掉找人记录，其他对话只解绑，重复投递无副作用", async () => {
  const f = fixture(db);
  const event = randomUUID();
  const record = await f.add(event);
  const orphan = await f.add(event, { soft: true });
  const draft = await f.add(event, { role: "event" });
  const chats = createConversations(db);
  const deliver = async () => {
    f.emit("event.deleted", { event_id: event });
    await f.job.poll();
  };
  f.page([event]);
  for (const status of ["published", "draft"] as const) {
    f.gates.get(event)!.status = status;
    await deliver();
    await record.verify(false);
    await orphan.verify(false);
    expect(await chats.eventId(draft.id)).toBe(event);
  }
  f.gates.delete(event);
  await deliver();
  await record.verify(true);
  await orphan.verify(true);
  await draft.verify(false);
  expect(await chats.eventId(draft.id)).toBeNull();
  const before = f.forget.mock.calls.length;
  await deliver();
  expect(f.forget.mock.calls).toHaveLength(before);
});

it("旧共享凭据不能启动新的清理", async () => {
  const f = fixture(db, false);
  const event = randomUUID();
  const record = await f.add(event);
  f.page([event]);
  f.emit("event.deleted", { event_id: event });
  await f.job.poll();
  expect(f.calls).toHaveLength(0);
  await record.verify(false);
});

it("投递结束后老调用迟到，无法重新写回消息、工具、回放或委派，牌据过期也不能复活", async () => {
  const f = fixture(db);
  const event = randomUUID();
  const row = await f.add(event);
  f.page([event]);
  await f.job.sweep();
  const store = createAgentStore(db);
  const stale = async () => {
    const message = {
      conversationId: row.id,
      runId: row.run,
      messageId: randomUUID(),
      seq: 3,
      content: "回来的旧资料",
      status: "completed",
    };
    await store.finish(message);
    await store.audit(row.run, 2, "match.find", true);
    const owner = { userId: row.owner, conversationId: row.id, turn: 1 };
    await expect(delegateCurrentTurn(f.client, row.run, owner)).rejects.toThrow();
    await expect(
      appendEvent(
        f.client,
        row.id,
        { type: "message.delta", data: { message_id: message.messageId, delta: message.content } },
        row.run,
      ),
    ).rejects.toThrow();
    await row.verify(true);
  };
  await stale();
  f.retired.clear();
  await stale();
});

it("注销先完成时，之前查到的候选不能再写入另一个人的新对话", async () => {
  const f = fixture(db);
  const id = randomUUID(),
    person = randomUUID();
  const record = await f.add(id);
  f.deleting.add(person);
  f.emit("account.deletion_requested", { user_id: person, requested_at: end });
  await f.job.poll();
  const sessionVisible = vi.fn(async () => ({ visible: false }));
  const store = createAgentStore(db, { sessionVisible });
  await expect(store.rememberPeople(record.id, record.owner, id, [person])).rejects.toMatchObject({
    code: "forbidden",
  });
  expect(sessionVisible).toHaveBeenCalledWith({
    event_id: id,
    user_id: record.owner,
    session_id: record.id,
    expected_ids: [person],
    require_history: true,
  });
  await record.verify(false);
});

it("失效牌据不能污染相同编号的新对话，新持有人仍能正常提问", async () => {
  const f = fixture(db);
  const event = randomUUID(),
    userId = randomUUID();
  const row = await f.add(event);
  f.page([event]);
  await f.job.sweep();
  f.retired.clear();
  const store = createAgentStore(db);
  const runId = randomUUID(),
    lock = row.keys[2]!;
  f.values.set(lock, runId);
  await store.create(row.id, userId, "profile");
  const payload = {
    conversationId: row.id,
    runId: row.run,
    userId: row.owner,
    messageId: randomUUID(),
    content: "旧对话",
    model: "fiction",
  };
  await expect(store.begin(payload)).rejects.toThrow();
  await store.finish({ ...payload, status: "completed", seq: 3 });
  const old = { userId: row.owner, conversationId: row.id, turn: 1 };
  await expect(delegateCurrentTurn(f.client, row.run, old)).rejects.toThrow();
  await expect(
    appendEvent(
      f.client,
      row.id,
      { type: "message.delta", data: { message_id: payload.messageId, delta: payload.content } },
      row.run,
    ),
  ).rejects.toThrow();
  const fresh = await store.begin({ ...payload, userId, runId, content: "新问题" });
  expect(fresh).toEqual({ seq: 1, context: [] });
  await delegateCurrentTurn(f.client, runId, { ...old, userId });
  const chats = createConversations(db);
  expect(await chats.userTexts(row.id)).toEqual(["新问题"]);
  expect(f.values.get(lock)).toBe(runId);
});

it("单场失败时继续清其他场次，补偿只重试未完成的数据", async () => {
  const f = fixture(db);
  const [a, b] = [randomUUID(), randomUUID()].sort() as [string, string];
  const first = await f.add(a),
    second = await f.add(b);
  f.page([a, b]);
  f.forget.mockRejectedValueOnce(new Error("网络断开"));
  await expect(f.job.sweep()).rejects.toThrow();
  await first.verify(false);
  await second.verify(true);
  expect(await f.job.sweep()).toBe(1);
  await first.verify(true);
  await second.verify(true);
});
it("历史补偿仅核验找人记录的已知候选，最多 300 个一批，匿名账号还要二次核对", async () => {
  const f = fixture(db);
  const existing = Array.from({ length: 300 }, () => randomUUID());
  const person = randomUUID(),
    stale = randomUUID(),
    missing = randomUUID();
  const outside = randomUUID(),
    event = randomUUID();
  const linked = await f.add(event, { soft: true, expected: [person] });
  const keep = [
    await f.add(event, { expected: existing }),
    await f.add(event, { expected: [stale, missing] }),
    await f.add(event, { role: "activity", expected: [outside] }),
    await f.add(event, { role: "profile", owner: person }),
  ];
  for (const id of [person, stale, outside]) f.reports.known.add(id);
  f.deleting.add(person);
  f.deleting.add(outside);
  await f.job.backfill();
  await linked.verify(true);
  for (const record of keep) await record.verify(false);
  expect(f.reports.batches.length).toBeGreaterThan(1);
  expect(f.reports.batches.every((ids) => ids.length > 0 && ids.length <= 300)).toBe(true);
  const checked = new Set(f.reports.batches.flat());
  for (const id of [...existing, person, stale, missing]) expect(checked.has(id)).toBe(true);
  expect(checked.has(outside)).toBe(false);
  const total = f.reports.batches.length;
  await f.job.backfill();
  expect(f.reports.batches).toHaveLength(total);
  f.now.time += 86400000;
  await f.job.backfill();
  expect(f.reports.batches.length).toBeGreaterThan(total);
});

it("核实历史注销遇到身份服务故障时不删除，恢复后立即补做，不等待下一天", async () => {
  const f = fixture(db);
  const person = randomUUID();
  const record = await f.add(randomUUID(), { expected: [person] });
  f.reports.known.add(person);
  f.deleting.add(person);
  f.reports.fail = true;
  await expect(f.job.backfill()).rejects.toThrow();
  await record.verify(false);
  f.reports.fail = false;
  await f.job.backfill();
  await record.verify(true);
});
it.each([true, false])(
  "活动服务不能反向解绑，旧路径拒绝后只处理已删除事件（分服务 %s）",
  async (secure) => {
    const f = fixture(db, secure);
    const eventId = randomUUID();
    const target = await f.add(eventId, { soft: true });
    const other = await f.add(randomUUID());
    f.page([eventId]);
    f.gates.get(eventId)!.status = "draft";
    const secret = randomUUID();
    const callers = secure
      ? { event: createHash("sha256").update(secret).digest("hex") }
      : undefined;
    const env = {
      LIBRECHAT_URL: "https://model.invalid",
      LIBRECHAT_API_KEY: randomUUID(),
      LIBRECHAT_ECHO_AGENT_ID: "fixture",
      MCP_SERVICE_KEY: randomUUID(),
      REDIS_URL: "redis://cache.invalid",
    };
    const { app, close } = await createAgentServiceApp({ ...f.options, callers, env });
    try {
      const token = secure ? "event." + secret : f.options.token;
      const reply = await app.request("/internal/agent/unbindEvent", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ event_id: eventId }),
      });
      expect(reply.status).toBe(404);
      await target.verify(false);
      expect(f.forget).not.toHaveBeenCalled();
      f.gates.delete(eventId);
      f.emit("event.deleted", { event_id: eventId });
      await f.job.poll();
      await target.verify(secure);
      await other.verify(false);
      if (!secure) expect(f.forget).not.toHaveBeenCalled();
    } finally {
      await close();
    }
  },
);
