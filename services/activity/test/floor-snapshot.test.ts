import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, afterAll, expect, it } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import type { ActivityKind, RecordConfig } from "@jiaoji/schema";
import type { CardReader } from "@jiaoji/server";
import { activityActions } from "../src/db";
import { commitScope } from "../src/records/scope";
import { createActivityService, type ActivitySignups } from "../src/service";
import type { Transaction } from "../src/service/types";
import { admin, conference, endsAt, guest, owner, peer, staff } from "./fixtures/conference";
import { png } from "./records-fixture";

let memory: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  memory = await createTestDb();
}, 60000);
afterAll(async () => memory?.pg.close());

function readCards(hooks: { cards?: () => Promise<void> }) {
  const cards: CardReader = async (ids) => {
    await hooks.cards?.();
    return new Map(
      ids.map((id) => [
        id,
        {
          id,
          displayName: "现场成员",
          status: "active" as const,
          handle: null,
          avatarUpdatedAt: null,
        },
      ]),
    );
  };
  return cards;
}

function floor() {
  const db = memory.db as unknown as Db;
  const room = conference(db);
  const trace: [string, Transaction][] = [];
  const revoked = new Set<string>();
  const hooks: { afterRoster?: () => Promise<void>; cards?: () => Promise<void> } = {};
  const signups: ActivitySignups = {
    async standing(input, tx) {
      if (tx) trace.push(["standing", tx]);
      if (revoked.has(input.user_id))
        return { standing: { role: "member", participant: true, onsite: false } };
      return room.signups.standing(input);
    },
    async roster(input, tx) {
      if (tx) trace.push(["roster", tx]);
      const result = await room.signups.roster(input);
      if (!tx && hooks.afterRoster) {
        const work = hooks.afterRoster;
        delete hooks.afterRoster;
        await work();
      }
      return result;
    },
  };
  const events = {
    gates: async () => room.gates,
    lockedGate: async (tx: Transaction, id: string) => {
      expect(id).toBe(room.id);
      trace.push(["gate", tx]);
      return { ...room.gate };
    },
  };
  const now = () => new Date(room.time.millis);
  const service = createActivityService(db, now, readCards(hooks), signups, events);
  return { ...room, db, service, revoked, hooks, trace };
}

async function board(kind: ActivityKind, config?: RecordConfig) {
  const room = floor();
  const { service, id, admissions, db } = room;
  const item = await service.create(owner, id, { kind, config });
  const update = (user: string, version: number, changes: Record<string, unknown>) =>
    service.update(user, id, item.id, { version, ...changes });
  const open = () => update(owner, 0, { open: true });
  function submit(user: string, request_id: string = randomUUID()) {
    const input = {
      version: 1,
      expected_user_id: user,
      commit_scope: commitScope(item.id, user, admissions.get(user)!),
      values: { note: "一起走" },
    };
    return service.act(user, id, item.id, { action: "submit", input, request_id });
  }
  const read = (user: string, name: string, version?: number) =>
    service.query(user, id, item.id, name, version);
  const receipts = () =>
    db.select().from(activityActions).where(eq(activityActions.activityId, item.id));
  return { ...room, item, update, open, submit, read, receipts };
}

it("接龙最后一席被刚获批的成员先占用，旧名单不能超额提交", async () => {
  const room = await board("relay", { capacity: 1 });
  await room.open();
  room.members.delete(peer);
  room.hooks.afterRoster = async () => {
    room.members.add(peer);
    await room.submit(peer);
  };
  await expect(room.submit(guest)).rejects.toMatchObject({
    code: "conflict",
    message: expect.stringContaining("名额"),
  });
  expect(await room.receipts()).toMatchObject([{ actorId: peer }]);
  const steps = room.trace.slice(-3);
  expect(steps.map(([name]) => name)).toEqual(["gate", "roster", "standing"]);
  expect(new Set(steps.map(([, tx]) => tx)).size).toBe(1);
});

it("缩减容量也核对刚入场并占位的成员", async () => {
  const room = await board("relay", { capacity: 2 });
  await room.open();
  await room.submit(guest);
  room.members.delete(peer);
  room.hooks.afterRoster = async () => {
    room.members.add(peer);
    await room.submit(peer);
  };
  await expect(room.update(owner, 1, { config: { capacity: 1 } })).rejects.toMatchObject({
    code: "conflict",
  });
  expect(await room.receipts()).toHaveLength(2);
});

it("管理员仍是成员但等锁期间已撤职，不能继续改设置或查看管理图片", async () => {
  const room = await board("article", { image: png() });
  room.hooks.afterRoster = async () => {
    room.revoked.add(admin);
  };
  await expect(room.update(admin, 0, { open: true })).rejects.toMatchObject({ code: "forbidden" });
  room.revoked.clear();
  room.hooks.afterRoster = async () => {
    room.revoked.add(admin);
  };
  await expect(room.read(admin, "preview", 0)).rejects.toMatchObject({ code: "forbidden" });
});

it("等锁期间重新入场，不能沿用旧表单和旧回执", async () => {
  const room = await board("relay", { capacity: 2 });
  await room.open();
  const request = randomUUID();
  await room.submit(guest, request);
  room.hooks.afterRoster = async () => {
    room.admissions.set(guest, randomUUID());
  };
  await expect(room.submit(guest, request)).rejects.toMatchObject({ code: "forbidden" });
  await expect(room.submit(guest, request)).rejects.toMatchObject({ code: "conflict" });
  expect(await room.receipts()).toHaveLength(1);
});

it("读取昵称时工作人员被撤职，不再交付名单", async () => {
  const room = await board("checkin");
  room.hooks.cards = async () => {
    room.revoked.add(staff);
  };
  await expect(room.read(staff, "people")).rejects.toMatchObject({ code: "forbidden" });
});

it("图片读取中跨过板块截止时间，确认版本仍一致也不交付", async () => {
  const room = await board("article", {
    image: png(),
    closes_at: new Date(endsAt - 1000).toISOString(),
  });
  await room.open();
  room.hooks.afterRoster = async () => {
    room.time.millis = endsAt - 1000;
  };
  await expect(room.read(guest, "image", 1)).rejects.toMatchObject({ code: "not_found" });
});

it("活动草稿开板不向成员排队发送通知", async () => {
  const room = await board("relay", { notify: true });
  room.gate.status = "draft";
  await room.open();
  expect(await room.notices()).toEqual([]);
});

it("提交成功的回包也要使用锁内最新占位数", async () => {
  const room = await board("relay", { capacity: 2 });
  await room.open();
  room.members.delete(peer);
  room.hooks.afterRoster = async () => {
    room.members.add(peer);
    await room.submit(peer);
  };
  expect(await room.submit(guest)).toMatchObject({ data: { count: 2, can_submit: false } });
});

it("更换目标入场编号后，不把锁外补签请求记在新一次入场上", async () => {
  const room = await board("checkin");
  room.hooks.afterRoster = async () => {
    room.admissions.set(peer, randomUUID());
  };
  const input = { user_id: peer, present: true };
  const request = { action: "mark", input, request_id: randomUUID() };
  await expect(room.service.act(owner, room.id, room.item.id, request)).rejects.toMatchObject({
    code: "conflict",
  });
  expect(await room.receipts()).toEqual([]);
});

it.each(["关闭", "删图", "换图", "重新入场", "结束"])(
  "核对权限时遇到%s，旧图片响应停止交付",
  async (change) => {
    const room = await board("article", { image: png() });
    await room.open();
    room.hooks.afterRoster = async () => {
      if (change === "重新入场") room.admissions.set(guest, randomUUID());
      if (change === "结束") room.gate.ends_at = new Date(room.time.millis).toISOString();
      if (change === "关闭") await room.update(owner, 1, { open: false });
      if (change === "删图") await room.update(owner, 1, { config: { body: "当日展览须知" } });
      if (change === "换图") {
        const image = png(1, Buffer.from([0, 32, 91, 77, 255]));
        await room.update(owner, 1, { config: { image } });
      }
    };
    await expect(room.read(guest, "image", 1)).rejects.toMatchObject({
      code: change === "重新入场" ? "forbidden" : "conflict",
    });
  },
);

it("读昵称时名单中有人重入，不能送出原入场的核对号", async () => {
  const room = await board("checkin");
  room.hooks.cards = async () => {
    room.admissions.set(guest, randomUUID());
  };
  await expect(room.read(staff, "people")).rejects.toMatchObject({ code: "conflict" });
});
