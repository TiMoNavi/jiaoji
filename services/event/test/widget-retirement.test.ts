import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createMemoryObjectStore } from "@jiaoji/server";
import { originalWidgetId, type WidgetInstance } from "@jiaoji/schema";
import { removeInstancePosts } from "../src/plaza/create";
import type { Transaction } from "../src/service/types";
import { owner, peer, phaseServer } from "./fixtures/phase-app";
import { riverStudio, times } from "./fixtures/phase-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  memory = await createTestDb();
}, 60000);
afterAll(async () => memory?.pg.close());

function createServer() {
  const raw = createMemoryObjectStore();
  const objects = { ...raw, delete: vi.fn(raw.delete) };
  const status = async () => ({ created: true, activities: [], issues: [] });
  let reject = false;
  const removeWidget = vi.fn(async (tx: Transaction, event: string, id: string) => {
    const keys = await removeInstancePosts(tx, event, id);
    if (reject) throw new Error("虚构的清理中断");
    return keys;
  });
  const server = phaseServer(memory.db as unknown as Db, () => new Date(times.before), {
    objects,
    activities: {
      applyPreset: status,
      presetStatus: status,
      copyConfiguration: status,
      removeWidget,
    },
  });
  return {
    server,
    objects,
    removeWidget,
    block: (value: boolean) => {
      reject = value;
    },
  };
}

async function start() {
  const { server, ...tools } = createServer();
  const { id } = await server.service.create(owner, riverStudio);
  await server.service.publish(owner, id);
  const update = (
    widgets: WidgetInstance[],
    removed: NonNullable<Parameters<typeof server.service.update>[2]["settings"]>["entrances"] = {},
  ) => server.service.update(owner, id, { settings: { entrances: { widgets, ...removed } } });
  const original: WidgetInstance = {
    kind: "plaza",
    id: originalWidgetId("plaza"),
    title: "原广场",
    open: true,
  };
  const extra = { ...original, id: randomUUID(), title: "第二个广场" };
  const upload = (instanceId: string) =>
    server.plaza
      .forInstance(instanceId)
      .uploadImage(id, peer, new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]), {
        width: 3,
        height: 3,
      });
  await update([original, extra]);
  return {
    ...tools,
    update,
    original,
    extra,
    id,
    upload,
  };
}

it("关闭、排序与改名不删除，真正删除只清该入口，失败不丢图也不占用原编号", async () => {
  const { objects, update, original, extra, removeWidget, upload, block, id } = await start();
  const a = await upload(original.id);
  const b = await upload(extra.id);
  await update([{ ...extra, open: false, title: "休息中" }, original]);
  expect(removeWidget).not.toHaveBeenCalled();
  block(true);
  await expect(update([original])).rejects.toThrow("清理中断");
  expect(objects.delete).not.toHaveBeenCalled();
  expect(objects.keys()).toHaveLength(2);
  block(false);
  await update([original]);
  expect(removeWidget).toHaveBeenLastCalledWith(expect.anything(), id, extra.id);
  expect(objects.delete).toHaveBeenCalledWith([expect.stringContaining(b.id)]);
  expect(objects.keys()).toEqual([expect.stringContaining(a.id)]);
  await expect(update([original, extra])).rejects.toThrow("失效");
  await update([]);
  expect(objects.delete).toHaveBeenCalledTimes(1);
  await update([], { removed: ["plaza"] });
  expect(objects.keys()).toHaveLength(0);
  await expect(update([original], { removed: [] })).rejects.toThrow("失效");
});
