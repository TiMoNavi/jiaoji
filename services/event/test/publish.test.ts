import type * as nodeCrypto from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { INVITE_CODE_ALPHABET, InviteCode, OwnedEvent } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { eventProfiles, events } from "../src/db";
import { admin, owner, peer, phaseServer } from "./fixtures/phase-app";
import { riverStudio, times } from "./fixtures/phase-samples";

// 让不同场次确定地抽中同一个码，检验换码后旧链接不会指向另一场。
const digits = vi.hoisted(() => [] as number[]);
vi.mock("node:crypto", async (load) => {
  const original = await load<typeof nodeCrypto>();
  return { ...original, randomInt: (max: number) => digits.shift() ?? original.randomInt(max) };
});

function draw(...codes: string[]) {
  digits.length = 0;
  for (const code of codes) {
    for (const char of InviteCode.parse(code)) digits.push(INVITE_CODE_ALPHABET.indexOf(char));
  }
}

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let server: ReturnType<typeof phaseServer>;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  server = phaseServer(db, () => new Date(times.before));
}, 60000);
afterAll(async () => memory?.pg.close());

const draft = async () => (await server.service.create(owner, riverStudio)).id;
const publish = (id: string) => server.service.publish(owner, id);
const reset = (id: string) => server.service.resetCode(owner, id);

it("H1 管理员能编辑但不能代发，普通成员不能看草稿，创建者确认后才有邀请码", async () => {
  const id = await draft();
  const edited = await server.call(admin, "PATCH", id, { title: "河岸创作营" });
  expect(OwnedEvent.parse(await edited.json())).toMatchObject({
    is_owner: false,
    status: "draft",
    info: { title: "河岸创作营" },
    code: null,
  });
  expect((await server.call(peer, "GET", id)).status).toBe(404);
  expect((await server.call(peer, "POST", id + "/publish")).status).toBe(404);
  expect((await server.call(admin, "POST", id + "/publish")).status).toBe(403);
  expect(await server.service.context(id)).toBeNull();
  await expect(reset(id)).rejects.toMatchObject({ code: "conflict" });
  draw("RVER23");
  expect(await publish(id)).toMatchObject({ is_owner: true, code: "RVER23" });
  expect((await server.call(admin, "POST", id + "/publish")).status).toBe(403);
});

it("创建者同时确认两次只生成一个码和一版活动档案，换码后重试发布返回当前码", async () => {
  const id = await draft();
  draw("BRDG23", "BRDG24");
  const [first, second] = await Promise.all([publish(id), publish(id)]);
  expect(first.code).toBe("BRDG23");
  expect(second).toEqual(first);
  expect((await reset(id)).code).toBe("BRDG24");
  expect((await publish(id)).code).toBe("BRDG24");
  expect(await db.select().from(eventProfiles).where(eq(eventProfiles.eventId, id))).toHaveLength(
    1,
  );
});

it("两个发布碰到同一码会重抽，已作废的码不会分给新场或在另一场换码时复活", async () => {
  const first = await draft();
  const second = await draft();
  draw("DAY222", "DAY222", "DAY333");
  const pair = await Promise.all([publish(first), publish(second)]);
  expect(pair.map((event) => event.code).sort()).toEqual(["DAY222", "DAY333"]);
  const retired = pair[0].code!;
  draw("DAY444", retired, "DAY555", retired, "DAY666");
  expect((await reset(first)).code).toBe("DAY444");
  expect((await publish(await draft())).code).toBe("DAY555");
  expect((await reset(second)).code).toBe("DAY666");
  expect(await server.service.invite(retired)).toBeNull();
});

it("旧版已发布活动手工登记的自定义编号在换码前后都不可重发", async () => {
  const id = await draft();
  await db
    .update(events)
    .set({ status: "published", inviteCode: "CAMP22" })
    .where(eq(events.id, id));
  expect((await server.service.invite("camp22"))?.id).toBe(id);
  draw("CAMP22", "CAMP23");
  expect((await reset(id)).code).toBe("CAMP23");
  draw("CAMP22", "CAMP24");
  expect((await publish(await draft())).code).toBe("CAMP24");
  expect(await server.service.invite("camp22")).toBeNull();
});

it("新场发布时跳过尚未登记但仍有效的旧码，已有邀请保持原场", async () => {
  const existing = await draft();
  await db
    .update(events)
    .set({ status: "published", inviteCode: "PAST23" })
    .where(eq(events.id, existing));
  draw("PAST23", "PAST24");
  const fresh = await publish(await draft());
  expect(fresh.code).toBe("PAST24");
  expect((await server.service.invite("PAST23"))?.id).toBe(existing);
});

it("同时换码仍然逐次作废，只有当前码能找到活动", async () => {
  const id = await draft();
  draw("TREE22", "TREE23", "TREE23", "TREE24");
  const first = await publish(id);
  const responses = await Promise.all([reset(id), reset(id)]);
  expect(responses.map((event) => event.code).sort()).toEqual(["TREE23", "TREE24"]);
  expect(await server.service.invite(first.code!)).toBeNull();
  expect(await server.service.invite("TREE23")).toBeNull();
  expect((await server.service.invite("TREE24"))?.id).toBe(id);
});

it("连续撞码时保留原邀请，重试换码成功后才关闭旧邀请", async () => {
  const id = await draft();
  draw(...Array<string>(9).fill("MEET22"));
  await publish(id);
  await expect(reset(id)).rejects.toMatchObject({ code: "unavailable" });
  expect((await server.service.invite("MEET22"))?.id).toBe(id);
  draw("MEET23");
  expect((await reset(id)).code).toBe("MEET23");
  expect(await server.service.invite("MEET22")).toBeNull();
});

it("生成邀请码后校验时段失败，整次发布回滚，修复时间后仍能使用该码", async () => {
  const tooShort = new Date(Date.parse(times.opens) + 1).toISOString();
  const { id } = await server.service.create(owner, { ...riverStudio, ends_at: tooShort });
  draw("HURR23");
  await expect(publish(id)).rejects.toMatchObject({ code: "validation_failed" });
  expect(await server.service.get(owner, id)).toMatchObject({ status: "draft", code: null });
  expect(await server.service.invite("HURR23")).toBeNull();
  await server.service.update(owner, id, riverStudio);
  draw("HURR23");
  expect((await publish(id)).code).toBe("HURR23");
});
