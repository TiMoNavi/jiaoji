import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { contactGrants } from "../src/db";
import { campus } from "./fixtures/campus";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(() => memory?.pg.close());

function setup() {
  const room = campus(db);
  const { event, published, services } = room;
  const cancel = () => {
    published.get(event)!.status = "cancelled";
  };
  const cancelDuringCheck = () => {
    const roster = services.signups.roster;
    services.signups.roster = async (input) => {
      const result = await roster(input);
      cancel();
      return result;
    };
  };
  const notices = () => db.select().from(outbox).where(eq(outbox.key, event));
  const grants = () => db.select().from(contactGrants).where(eq(contactGrants.eventId, event));
  return { ...room, cancel, cancelDuringCheck, notices, grants };
}

it("核对名册期间取消，不能按先前的场次状态新建好友申请或发送通知", async () => {
  const { send, alice, bob, event, cancelDuringCheck, grants, notices } = setup();
  cancelDuringCheck();
  expect((await send(alice, bob, event)).status).toBe(409);
  expect(await grants()).toEqual([]);
  expect(await notices()).toEqual([]);
});

it("最后复核场次失败，不能新建申请，恢复后可以再试", async () => {
  const { services, send, alice, bob, event, grants, notices } = setup();
  const gates = services.events.gates;
  let checks = 0;
  services.events.gates = async (input) => {
    if (++checks === 2) throw new Error("模拟查询失败");
    return gates(input);
  };
  expect((await send(alice, bob, event)).status).toBe(503);
  expect(await grants()).toEqual([]);
  expect(await notices()).toEqual([]);
  expect((await send(alice, bob, event)).status).toBe(201);
});

it("答复期间取消，不能将待处理申请转为好友，也不发同意通知", async () => {
  const { submit, decide, bob, cancelDuringCheck, notices, grants } = setup();
  const id = await submit();
  cancelDuringCheck();
  expect((await decide(id, bob)).status).toBe(409);
  expect(await grants()).toMatchObject([{ id, status: "pending" }]);
  expect(await notices()).toHaveLength(1);
});

it("取消后同场入口和旧入口都不能再申请，老朋友仍能查看和解除关系", async () => {
  const room = setup();
  const { event, alice, bob, charlie, send, submit, decide, cancel, api, call, inbox } = room;
  const existing = await submit();
  expect((await decide(existing, bob)).ok).toBe(true);
  const pending = await submit(charlie, bob);
  cancel();
  expect((await send(alice, charlie, event)).status).toBe(409);
  expect((await send(alice, charlie)).status).toBe(409);
  expect((await decide(pending, bob)).status).toBe(404);
  const connected = () => api.connected({ a: alice, b: bob });
  expect(await connected()).toEqual({ connected: true });
  expect(await inbox(bob)).toMatchObject({ incoming: [], contacts: [{ grant_id: existing }] });
  expect((await call(alice, "friends/" + existing, "DELETE")).status).toBe(204);
  expect(await connected()).toEqual({ connected: false });
  expect((await send(charlie, bob, room.host([charlie, bob]))).status).toBe(201);
});
