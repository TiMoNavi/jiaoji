import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { contactAccessLog, contactGrants } from "../src/db";
import { eraseContacts } from "../src/public";
import { modelClub, reference } from "./fixtures/model-club";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

it("收到介绍时只给目标本人发一条通知，重复提交和反向请求不额外发信", async () => {
  const { sender, receiver, peer, eventId, send, submit, grants, notices, decide } = modelClub(db);
  const id = await submit();
  const repeat = await send();
  expect(await repeat.json()).toMatchObject({ id, already_sent: true });
  const incoming = await send(receiver, sender);
  expect(incoming.status).toBe(200);
  expect(await incoming.json()).toEqual({ id, status: "incoming", already_sent: true });
  expect((await decide(id, "accepted", sender)).status).toBe(404);
  expect((await decide(id, "accepted", peer)).status).toBe(404);
  const [grant] = await grants();
  expect(await notices()).toEqual([
    {
      event_id: eventId,
      kind: "introduction",
      target_id: id,
      recipient_ids: [receiver],
      version: grant!.createdAt.getTime(),
      occurred_at: grant!.createdAt.toISOString(),
    },
  ]);
});

it("接受只通知发起人一次，原申请随即过期，回应不包含介绍内容和联系方式", async () => {
  const { eventId, sender, receiver, submit, decide, send, grants, notices, open } = modelClub(db);
  const id = await submit();
  const first = (await notices())[0]!;
  expect(await open(reference(first, receiver))).toBe(true);
  expect((await decide(id, "accepted")).status).toBe(200);
  expect((await decide(id, "ignored")).status).toBe(409);
  expect((await send()).status).toBe(200);
  const [grant] = await grants();
  const answer = grant!.decidedAt!;
  const received = await notices();
  expect(received).toEqual([
    first,
    {
      event_id: eventId,
      kind: "introduction_result",
      target_id: id,
      recipient_ids: [sender],
      version: answer.getTime(),
      occurred_at: answer.toISOString(),
    },
  ]);
  expect(await open(reference(first, receiver))).toBe(false);
  expect(await open(reference(received[1]!, sender))).toBe(true);
  expect(await open(reference(received[1]!, receiver))).toBe(false);
  expect(await db.select().from(contactAccessLog)).toEqual([]);
});

it("跳过且重试不发新通知，撤回重发的通知与原通知互不通用", async () => {
  const { receiver, submit, decide, send, notices, open, withdraw } = modelClub(db);
  const first = await submit();
  expect((await decide(first, "ignored")).status).toBe(200);
  expect(await (await send()).json()).toEqual({ id: first, status: "pending", already_sent: true });
  expect(await notices()).toHaveLength(1);
  expect((await withdraw(first)).status).toBe(200);
  const second = await submit();
  expect(second).not.toBe(first);
  expect(await (await send()).json()).toMatchObject({ id: second, already_sent: true });
  const rows = await notices();
  expect(rows).toHaveLength(2);
  const old = reference(rows[0]!, receiver);
  const fresh = reference(rows[1]!, receiver);
  expect(fresh.version).toBeGreaterThan(old.version);
  expect(await open(old)).toBe(false);
  expect(await open({ ...fresh, version: old.version })).toBe(false);
  expect(await open(fresh)).toBe(true);
});

it("同向并发发送只建一条，竞争回应只允许其中一次成功", async () => {
  const { send, grants, notices, decide } = modelClub(db);
  const created = await Promise.all([send(), send()]);
  expect(created.map((response) => response.status).sort()).toEqual([200, 201]);
  const rows = await grants();
  expect(rows).toHaveLength(1);
  const id = rows[0]!.id;
  const decisions = await Promise.all([decide(id, "accepted"), decide(id, "accepted")]);
  expect(decisions.map((response) => response.status).sort()).toEqual([200, 409]);
  expect((await notices()).map((row) => row.kind)).toEqual(["introduction", "introduction_result"]);
});

it("双方同时申请时沿用已有请求，通知只给实际收件人", async () => {
  const { sender, receiver, send, grants, notices } = modelClub(db);
  const pending = await Promise.all([send(), send(receiver, sender)]);
  expect(pending.map((response) => response.status).sort()).toEqual([200, 201]);
  const rows = await grants();
  expect(rows).toHaveLength(1);
  const grant = rows[0]!;
  expect(grant.status).toBe("pending");
  const reverse = pending.find((response) => response.status === 200)!;
  expect(await reverse.json()).toEqual({ id: grant.id, status: "incoming", already_sent: true });
  expect(await notices()).toEqual([
    expect.objectContaining({
      target_id: grant.id,
      kind: "introduction",
      recipient_ids: [grant.targetId],
    }),
  ]);
});

it("通知必须与本场、当前申请、收件人、状态和版本一致", async () => {
  const { sender, receiver, peer, submit, notices, open } = modelClub(db);
  const id = await submit();
  const request = reference((await notices())[0]!, receiver);
  for (const input of [
    { ...request, event_id: randomUUID() },
    { ...request, target_id: randomUUID() },
    { ...request, user_id: sender },
    { ...request, user_id: peer },
    { ...request, version: request.version + 1 },
    { ...request, kind: "team_request" as const },
    { ...request, kind: "introduction_result" as const, user_id: sender },
  ])
    expect(await open(input)).toBe(false);
  await db.update(contactGrants).set({ via: "qr_mutual" }).where(eq(contactGrants.id, id));
  expect(await open(request)).toBe(false);
  await db
    .update(contactGrants)
    .set({ via: "request", eventId: null })
    .where(eq(contactGrants.id, id));
  expect(await open(request)).toBe(false);
});

it.each(["introduction", "introduction_result"] as const)(
  "双方离场、待审、重新入场或注销后 %s 不可打开",
  async (kind) => {
    const { sender, receiver, submit, decide, notices, open, services } = modelClub(db);
    const id = await submit();
    if (kind === "introduction_result") await decide(id, "accepted");
    const notice = (await notices()).at(-1)!;
    const input = reference(notice, kind === "introduction" ? receiver : sender);
    expect(await open(input)).toBe(true);
    for (const user of [sender, receiver]) {
      const original = services.members.get(user)!;
      services.members.delete(user);
      expect(await open(input)).toBe(false);
      for (const state of ["removed", "pending", "left"]) {
        services.members.set(user, { ...original, state });
        expect(await open(input)).toBe(false);
      }
      for (const joined_at of [null, "无效时间", "2999-01-01T00:00:00.000Z"]) {
        services.members.set(user, { ...original, joined_at });
        expect(await open(input)).toBe(false);
      }
      services.members.set(user, original);
      services.inactive.add(user);
      expect(await open(input)).toBe(false);
      services.inactive.delete(user);
    }
    await eraseContacts(db, receiver);
    expect(await open(input)).toBe(false);
  },
);

it("权限核验期间撤销授权，旧回应不再可用", async () => {
  const { sender, submit, decide, notices, open, services } = modelClub(db);
  const id = await submit();
  await decide(id, "accepted");
  const referenceToResult = reference((await notices())[1]!, sender);
  const cards = services.identity.cards;
  services.identity.cards = async (input) => {
    await db
      .update(contactGrants)
      .set({ status: "revoked", revokedAt: new Date() })
      .where(eq(contactGrants.id, id));
    return cards(input);
  };
  expect(await open(referenceToResult)).toBe(false);
});

it("成员服务失败时显式报错，恢复后仍按真实状态核验", async () => {
  const { receiver, submit, notices, open, services } = modelClub(db);
  await submit();
  const input = reference((await notices())[0]!, receiver);
  const check = services.signups.roster;
  services.signups.roster = async () => {
    throw new Error("虚构服务不可用");
  };
  await expect(open(input)).rejects.toThrow();
  services.signups.roster = check;
  expect(await open(input)).toBe(true);
});

it("通知写入失败时请求或同意一起回滚，恢复后可重试", async () => {
  const { send, submit, decide, grants, notices } = modelClub(db);
  const block = async () => {
    await db.execute(sql`alter table shared.outbox add constraint test_hold_contact
    check (topic <> 'notification.requested') not valid`);
  };
  const restore = async () => {
    await db.execute(sql`alter table shared.outbox drop constraint test_hold_contact`);
  };
  await block();
  try {
    expect((await send()).ok).toBe(false);
  } finally {
    await restore();
  }
  expect(await grants()).toHaveLength(0);
  const id = await submit();
  await block();
  try {
    expect((await decide(id, "accepted")).ok).toBe(false);
  } finally {
    await restore();
  }
  expect((await grants())[0]?.status).toBe("pending");
  expect(await notices()).toHaveLength(1);
  expect((await decide(id, "accepted")).status).toBe(200);
  expect(await notices()).toHaveLength(2);
});
