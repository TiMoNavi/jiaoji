import { randomUUID } from "node:crypto";
import { type Db, outbox } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { z } from "zod";
import { contactGrants } from "../src/db";
import { withdrawResendLimit } from "../src/limits";
import { campus, note } from "./fixtures/campus";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(() => memory?.pg.close());

const another = { message: "一起研究承重吗？" };
const withNote = { message: note };

function room(options: Parameters<typeof campus>[1] = {}) {
  const at = new Date("2035-05-01T15:59:59.999Z");
  const group = campus(db, { clock: () => new Date(at), ...options });
  const { alice, bob, event, call, submit, send } = group;
  const change = (id: string, body: object) => call(alice, "requests/" + id, "PATCH", body);
  const withdraw = async (id: string) => {
    expect((await change(id, { action: "withdraw" })).status).toBe(200);
  };
  const sendAndWithdraw = async (extra = {}) => {
    const id = await submit(alice, bob, event, extra);
    await withdraw(id);
    return id;
  };
  const retry = (extra = {}) => send(alice, bob, event, extra);
  return { ...group, at, change, withdraw, sendAndWithdraw, retry };
}

async function grantId(response: Response) {
  return z.object({ id: z.uuid() }).parse(await response.json()).id;
}

async function exhausted(attempt: Promise<Response> | Response) {
  const response = await attempt;
  expect(response.status).toBe(429);
  expect(await response.json()).toMatchObject({
    error: {
      code: "resend_limit_reached",
      message: "这场活动里给 TA 重发请求的次数已用完。可以看看其他人。",
    },
  });
}

it.each([
  ["改写理由后重发", withNote, another],
  ["两种不同的理由", another, withNote],
  ["两次同一句", withNote, withNote],
  ["两次同一问句", another, another],
] as const)("默认同场同向只有一次重发，%s，跨日仍受限", async (_name, first, next) => {
  const { event, at, retry, sendAndWithdraw } = room();
  await sendAndWithdraw(first);
  await sendAndWithdraw(next);
  await exhausted(retry(withNote));
  at.setTime(at.getTime() + 1);
  await exhausted(retry(another));
  expect(
    await db.select().from(contactGrants).where(eq(contactGrants.eventId, event)),
  ).toHaveLength(2);
  expect(await db.select().from(outbox).where(eq(outbox.key, event))).toHaveLength(2);
});

it("先前被忽略的请求不扣重发额度，主动撤回后被忽略的重发计一次，重试不能打扰对方", async () => {
  const { bob, submit, decide, retry, withdraw } = room();
  const original = await submit();
  expect((await decide(original, bob, "ignored")).ok).toBe(true);
  expect((await retry()).status).toBe(200);
  await withdraw(original);
  const request_id = randomUUID();
  const sent = await retry({ request_id });
  expect(sent.status).toBe(201);
  const id = await grantId(sent);
  expect((await decide(id, bob, "ignored")).ok).toBe(true);
  expect(await (await retry({ request_id })).json()).toMatchObject({
    id,
    status: "pending",
    already_sent: true,
  });
  expect((await retry({ request_id: randomUUID() })).status).toBe(200);
  await withdraw(id);
  await exhausted(retry({ request_id: randomUUID() }));
});

it("补句不会恢复任何额度，重发限制优先于当天的申请上限", async () => {
  const { event, alice, bob, change, submit, retry, withdraw, sendAndWithdraw, at } = room({
    dailyRequestLimit: 1,
  });
  const first = await submit(alice, bob, event, another);
  expect((await change(first, { action: "append", message: note })).ok).toBe(true);
  await withdraw(first);
  expect(await (await retry(another)).json()).toMatchObject({ error: { code: "rate_limited" } });
  expect((await retry(withNote)).status).toBe(429);
  at.setTime(at.getTime() + 1);
  await sendAndWithdraw(withNote);
  await exhausted(retry(another));
  await exhausted(retry(withNote));
});

it("并发只交付一份重发，原请求重放、待处理重复和反向点击不再扣额度", async () => {
  const { alice, bob, event, send, retry, withdraw, sendAndWithdraw } = room({
    withdrawResendLimit: 2,
  });
  await sendAndWithdraw();
  const request_id = randomUUID();
  const responses = await Promise.all([
    retry({ request_id }),
    retry({ request_id }),
    retry(another),
  ]);
  expect(responses.map((response) => response.status).sort()).toEqual([200, 200, 201]);
  const ids = await Promise.all(responses.map(grantId));
  expect(new Set(ids).size).toBe(1);
  expect(await (await send(bob, alice, event)).json()).toMatchObject({ status: "incoming" });
  await withdraw(ids[0]!);
  await sendAndWithdraw();
  await exhausted(retry());
});

it("同场换收件人或发件人、换场、反向各自计算，已收到的请求仍可确认", async () => {
  const { alice, bob, charlie, event, submit, host, retry, sendAndWithdraw, call } = room({
    withdrawResendLimit: 0,
  });
  await sendAndWithdraw();
  await exhausted(retry());
  await submit(alice, charlie, event);
  await submit(charlie, bob, event);
  const elsewhere = await submit(alice, bob, host([alice, bob]));
  expect((await call(alice, "requests/" + elsewhere, "PATCH", { action: "withdraw" })).ok).toBe(
    true,
  );
  const received = await submit(bob, alice, event);
  expect(await (await retry()).json()).toMatchObject({ status: "incoming", id: received });
});

it.each(["alice", "bob"] as const)(
  "自动清理旧入场的待办不触发上限，主动撤回后重新入场也不重置 · %s",
  async (key) => {
    const group = room({ withdrawResendLimit: 0 });
    const { alice, bob, event, retry, submit, arrive, sendAndWithdraw } = group;
    await submit(alice, bob, event, another);
    arrive(event, group[key]);
    await sendAndWithdraw();
    arrive(event, group[key]);
    await exhausted(retry());
  },
);

it("撤回后成功重发即占额度，即使收件人重新入场使该重发失效也不能绕过", async () => {
  const { bob, event, submit, arrive, retry, sendAndWithdraw } = room();
  await sendAndWithdraw();
  await submit();
  arrive(event, bob);
  await exhausted(retry());
});

it("历史撤销未记决定时刻不能推断为主动撤回，只从新一次明确撤回开始限制", async () => {
  const { alice, bob, event, at, sendAndWithdraw, retry } = room({ withdrawResendLimit: 0 });
  await db.insert(contactGrants).values({
    eventId: event,
    requesterId: alice,
    targetId: bob,
    status: "revoked",
    via: "request",
    createdAt: at,
    revokedAt: at,
    initiallyBlank: true,
  });
  await sendAndWithdraw();
  await exhausted(retry());
});

it("核对失败、未入场、通知写入失败都没有送达，恢复后同一编号仍能重发", async () => {
  const { rooms, event, bob, sendAndWithdraw, retry, withdraw } = room();
  await sendAndWithdraw();
  const request_id = randomUUID();
  expect((await retry({ request_id, recommendation_id: randomUUID() })).status).toBe(403);
  const seat = rooms.get(event)!.get(bob)!;
  rooms.get(event)!.delete(bob);
  expect((await retry({ request_id })).status).toBe(403);
  rooms.get(event)!.set(bob, seat);
  await db.execute(
    sql`alter table shared.outbox add constraint test_resend_outbox check (topic <> 'notification.requested') not valid`,
  );
  try {
    expect((await retry({ request_id })).ok).toBe(false);
  } finally {
    await db.execute(sql`alter table shared.outbox drop constraint test_resend_outbox`);
  }
  const result = await retry({ request_id });
  expect(result.status).toBe(201);
  await withdraw(await grantId(result));
  await exhausted(retry());
});

it("重发额度默认 1，支持 0 和正整数，不能把空值、分数、负数或超大整数当配置", () => {
  expect(withdrawResendLimit.parse(undefined)).toBe(1);
  expect(withdrawResendLimit.parse("0")).toBe(0);
  expect(withdrawResendLimit.parse("3")).toBe(3);
  for (const bad of [
    null,
    false,
    "",
    " ",
    "1.5",
    "-1",
    "NaN",
    "1e3",
    1.5,
    -1,
    Number.MAX_SAFE_INTEGER + 1,
  ])
    expect(withdrawResendLimit.safeParse(bad).success).toBe(false);
});
