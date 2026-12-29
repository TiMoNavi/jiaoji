import { createHash, randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { CONTACT_SUBMISSION, type RecommendationProof } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createContactSubmission } from "../src";
import { contactGrants } from "../src/db";
import { createContactService } from "../src/main";
import { deliverIntroduction } from "../src/delivery";
import { campus, note } from "./fixtures/campus";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(() => memory?.pg.close());

function setup() {
  const room = campus(db, { dailyRequestLimit: 1 });
  const { alice, event, bob, services, rooms } = room;
  const input = {
    event_id: event,
    target_id: bob,
    recommendation_id: randomUUID(),
    request_id: randomUUID(),
    message: note,
  };
  const proof: RecommendationProof = {
    user_id: alice,
    event_id: event,
    target_id: bob,
    recommendation_id: input.recommendation_id,
    requester_admission_id: rooms.get(event)!.get(alice)!.admission_id,
    target_admission_id: rooms.get(event)!.get(bob)!.admission_id,
  };
  const { submitIntroduction } = createContactSubmission(db, services);
  function submit(verified: RecommendationProof | null) {
    return submitIntroduction({ user_id: alice, input, proof: verified });
  }
  return { ...room, input, proof, submit, submitIntroduction };
}

it("首次必须核对六项来源，失败不扣额度，原号重试即使推荐已撤下也只取原回执", async () => {
  const { event, submit, proof, alice, input, submitIntroduction } = setup();
  const invalid = Object.keys(proof).map((key) => ({ ...proof, [key]: randomUUID() }));
  for (const mismatch of [null, ...invalid])
    await expect(submit(mismatch)).rejects.toMatchObject({ code: "forbidden" });
  expect(await db.select().from(outbox).where(eq(outbox.key, event))).toEqual([]);
  const result = await submit(proof);
  expect(result).toMatchObject({ already_sent: false, status: "pending" });
  for (const mismatch of [null, ...invalid])
    expect(await submit(mismatch)).toEqual({ ...result, already_sent: true });
  const next = { ...input, request_id: randomUUID() };
  await expect(
    submitIntroduction({ user_id: alice, input: next, proof: null }),
  ).rejects.toMatchObject({ code: "forbidden" });
  const rows = await db.select().from(contactGrants).where(eq(contactGrants.eventId, event));
  expect(rows).toHaveLength(1);
  expect(rows[0]?.recommendationId).toBe(input.recommendation_id);
  expect(await db.select().from(outbox).where(eq(outbox.key, event))).toHaveLength(1);
});

it.each(["alice", "bob"] as const)(
  "重新入场后旧凭据不可新发，旧回执不可复活 %s",
  async (person) => {
    const room = setup();
    await room.submit(room.proof);
    room.arrive(room.event, room[person]);
    await expect(room.submit(room.proof)).rejects.toMatchObject({ code: "conflict" });
    const input = { ...room.input, request_id: randomUUID() };
    await expect(
      room.submitIntroduction({ user_id: room.alice, input, proof: room.proof }),
    ).rejects.toMatchObject({ code: "forbidden" });
  },
);

it("旧公开 POST 不存在，只有具名入口可提交，浏览器字段和共享凭据无效", async () => {
  const { alice, proof, input } = setup();
  const origin = "https://workshop.test";
  const token = randomUUID();
  const hash = createHash("sha256").update(token).digest("hex");
  const options = {
    db,
    origin,
    token,
    contactKey: randomUUID(),
    identityUrl: origin,
    eventUrl: origin,
    fetch: vi.fn<typeof fetch>(),
  };
  const app = createContactService({
    ...options,
    callers: { api: hash, match: hash, profile: hash, notify: hash },
  });
  const body = JSON.stringify({ user_id: alice, proof, input });
  const method = "POST";
  const path = "/internal/contact/submitIntroduction";
  expect((await app.request("/api/contacts/requests", { method, body })).status).toBe(404);
  for (const caller of ["match", "notify", "profile", "contact", "agent"]) {
    const headers = { Authorization: "Bearer " + caller + "." + token };
    expect((await app.request(path, { method, body, headers })).status).toBe(401);
  }
  const shared = createContactService(options);
  const headers = { Authorization: "Bearer " + token };
  expect((await shared.request(path, { method, body, headers })).status).toBe(401);
  expect(
    CONTACT_SUBMISSION.submitIntroduction.input.safeParse({
      user_id: alice,
      input: { ...input, proof },
      proof: null,
    }).success,
  ).toBe(false);
  expect(options.fetch).not.toHaveBeenCalled();
});

it.each(["available", "expired", "retry"] as const)(
  "补发只查本人和目标版本，%s 不传正文或成员变更",
  async (status) => {
    const target = {
      kind: "introduction" as const,
      user_id: randomUUID(),
      event_id: randomUUID(),
      target_id: randomUUID(),
      version: 1,
    };
    const job = { ...target, source_id: randomUUID(), revision: 7 };
    const queue = {
      deliveryCandidate: vi.fn(async () => ({ job })),
      settleDelivery: vi.fn(async () => ({})),
    };
    const verify = vi.fn(async () => {
      if (status === "retry") throw new Error("offline");
      return { available: status === "available" };
    });
    expect(await deliverIntroduction(queue, verify)).toBe(1);
    expect(verify).toHaveBeenCalledWith(target);
    expect(queue.settleDelivery).toHaveBeenCalledExactlyOnceWith({ ...job, status });
  },
);
