import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createMemoryObjectStore } from "@jiaoji/server";
import { admin, owner, peer, phaseServer } from "./fixtures/phase-app";
import { plazaNotifications } from "./fixtures/plaza";
import { riverStudio, times } from "./fixtures/phase-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let server: ReturnType<typeof phaseServer>;
let eventId: string;
const clock = () => new Date(times.before);
const body = "虚构的展台改到长桌旁";

beforeAll(async () => {
  memory = await createTestDb();
  server = phaseServer(memory.db as unknown as Db, clock, {
    objects: createMemoryObjectStore(),
    noticeMembers: async () => [peer],
  });
}, 60000);
beforeEach(async () => {
  eventId = (await server.service.create(owner, riverStudio)).id;
  await server.service.publish(owner, eventId);
});
afterAll(async () => memory?.pg.close());

const announce = () =>
  server.plaza.createPost(eventId, admin, { kind: "announcement", body, image_ids: [] });
const notifications = () => plazaNotifications(memory, eventId);

// 只给这一份测试内存库加临时约束，模拟消息写入出错，验证帖子、举报与发件箱共用事务。
async function unavailableOutbox(action: () => Promise<void>) {
  await memory.pg.exec(
    "alter table shared.outbox add constraint test_offline check (topic <> 'notification.requested') not valid",
  );
  try {
    await action();
  } finally {
    await memory.pg.exec("alter table shared.outbox drop constraint test_offline");
  }
}

it("只改图片也递增公告版本。重复保存同一组图不提示第二次", async () => {
  const post = await announce();
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 7, 8, 9]);
  const image = await server.plaza.uploadImage(eventId, admin, png, { width: 1, height: 1 });
  const update = (image_ids: string[]) =>
    server.plaza.updatePost(eventId, admin, post.id, { body, image_ids });
  await update([image.id]);
  await update([image.id]);
  await update([]);
  const messages = await notifications();
  expect(messages.map((item) => item.version)).toEqual([1, 2, 3]);
  for (const message of messages) {
    expect(message).toMatchObject({
      kind: "announcement",
      target_id: post.id,
      recipient_ids: "active",
    });
  }
});

it("发件箱写入失败时没有半发出的公告，也没有丢失的公告更新", async () => {
  await unavailableOutbox(async () => {
    await expect(announce()).rejects.toThrow();
  });
  expect((await server.plaza.posts(eventId, peer)).items).toEqual([]);
  const post = await announce();
  const edit = { body: "虚构的展台改到门口", image_ids: [] };
  await unavailableOutbox(async () => {
    await expect(server.plaza.updatePost(eventId, admin, post.id, edit)).rejects.toThrow();
  });
  expect(await server.plaza.getPost(eventId, peer, post.id)).toMatchObject({ body });
  expect(await notifications()).toHaveLength(1);
  await server.plaza.updatePost(eventId, admin, post.id, edit);
  expect((await notifications()).map((item) => item.version)).toEqual([1, 2]);
});

it("处理通知写失败，撤帖和结案一起回滚；用原编号重试只通知一次", async () => {
  const post = await server.plaza.createPost(eventId, owner, { kind: "post", body, image_ids: [] });
  const report = await server.plaza.reportPost(eventId, peer, {
    request_id: randomUUID(),
    target_kind: "post",
    target_id: post.id,
    reason: "harassment",
  });
  const input = { request_id: randomUUID(), version: 1, decision: "hide" } as const;
  const hide = () => server.plaza.resolveReport(eventId, admin, report.id, input);
  await unavailableOutbox(async () => {
    await expect(hide()).rejects.toThrow();
  });
  expect(await server.plaza.getPost(eventId, peer, post.id)).toMatchObject({ body });
  expect(await server.plaza.report(eventId, peer, report.id)).toEqual(report);
  expect(await notifications()).toHaveLength(0);
  const result = await hide();
  expect(result).toMatchObject({ status: "hidden", version: 2 });
  expect(await hide()).toEqual(result);
  expect(await notifications()).toHaveLength(1);
});

function onHome(version: number, user_id = peer) {
  return server.plaza.notificationAvailable({
    event_id: eventId,
    target_id: eventId,
    user_id,
    kind: "announcement",
    version,
  });
}

it("主页公告改动时只按版本通知入场者，关广场仍能看，清空后旧通知不能打开", async () => {
  const change = (announcement: string) => server.service.update(admin, eventId, { announcement });
  await expect(server.service.update(peer, eventId, { announcement: body })).rejects.toThrow();
  await Promise.all([change(body), change(body)]);
  await server.service.update(owner, eventId, { settings: { plaza: { enabled: false } } });
  expect(await onHome(1)).toBe(true);
  expect(await onHome(1, randomUUID())).toBe(false);
  await change("纸桥移至四号桌");
  expect(await onHome(1)).toBe(false);
  expect(await onHome(2)).toBe(true);
  await change("");
  expect(await onHome(2)).toBe(false);
  await change(body);
  expect(await onHome(1)).toBe(false);
  expect(await notifications()).toEqual(
    [1, 2, 4].map((version) => ({
      kind: "announcement",
      event_id: eventId,
      target_id: eventId,
      recipient_ids: [peer],
      version,
      occurred_at: clock().toISOString(),
    })),
  );
});

it("主页公告写入与通知同成同败，草稿内编辑不发通知", async () => {
  const draft = await server.service.create(owner, riverStudio);
  await server.service.update(owner, draft.id, { announcement: body });
  await server.service.publish(owner, draft.id);
  expect(await plazaNotifications(memory, draft.id)).toHaveLength(0);
  await unavailableOutbox(async () => {
    await expect(server.service.update(owner, eventId, { announcement: body })).rejects.toThrow();
  });
  await server.service.update(owner, eventId, { announcement: body });
  expect(await notifications()).toHaveLength(1);
  expect(await onHome(1)).toBe(true);
});
