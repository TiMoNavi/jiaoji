import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createApp } from "@jiaoji/server";
import { createMaterialLibrary } from "../src";
import { materialChunks, materials } from "../src/db";
import { createMaterialApi } from "../src/public";
import { createMaterialService } from "../src/service";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

async function document(userId: string, title: string, aiUse: string[], kind = "file") {
  const id = randomUUID();
  await db.insert(materials).values({
    id,
    userId,
    title,
    kind,
    status: "ready",
    aiUse,
    url: kind === "link" ? "https://fiction.example/" + title : null,
  });
  await db.insert(materialChunks).values({ materialId: id, seq: 0, text: "虚构正文-" + title });
  return id;
}

it("未经画像用途授权的文件、链接和照片，不能通过访谈摘要或引文编号读到", async () => {
  const user_id = randomUUID(),
    api = createMaterialApi(db);
  const chosen = await document(user_id, "林间步道", ["build"]);
  const hidden = await document(user_id, "不使用的文档", []);
  const link = await document(user_id, "private", ["match_rank"], "link");
  const image = await document(user_id, "个人图片", [], "photo");
  const foreign = await document(randomUUID(), "别人的文件", ["build"]);
  const ids = [chosen, hidden, link, image, foreign];
  const { items } = await api.digest({ user_id });
  expect(items).toMatchObject([{ id: chosen, title: "林间步道", excerpt: "虚构正文-林间步道" }]);
  expect(await api.texts({ user_id, ids })).toEqual({
    items: [{ id: chosen, text: "虚构正文-林间步道" }],
  });
  await db.update(materials).set({ aiUse: [] }).where(eq(materials.id, chosen));
  expect(await api.digest({ user_id })).toEqual({ items: [] });
  expect(await api.texts({ user_id, ids })).toEqual({ items: [] });
});

function materialService() {
  return createMaterialService({
    db,
    identity: { cards: vi.fn() },
    enqueue: vi.fn(),
    storage: { signUpload: vi.fn(), read: vi.fn(), write: vi.fn(), head: vi.fn(), delete: vi.fn() },
  });
}

it("先按授权过滤再限制摘要数量，未选 AI 的材料仍由本人管理", async () => {
  const userId = randomUUID();
  const selected = await document(userId, "已授权", ["build"]);
  for (let i = 0; i < 12; i++) await document(userId, "本人留存-" + i, []);
  const api = createMaterialApi(db);
  expect((await api.digest({ user_id: userId })).items.map((item) => item.id)).toEqual([selected]);
  const service = materialService();
  expect(await service.list({ userId })).toHaveLength(13);
  expect((await service.list({ userId }, true)).map((item) => item.id)).toEqual([selected]);
});

it("核对引文能看全部有序段落，开场摘要只带前两段，未完成文件始终无正文", async () => {
  const user_id = randomUUID();
  const chosen = await document(user_id, "路线", ["build"]);
  await db.insert(materialChunks).values([
    { materialId: chosen, seq: 2, text: "第三段" },
    { materialId: chosen, seq: 1, text: "第二段" },
  ]);
  const api = createMaterialApi(db);
  const input = { user_id, ids: [chosen] };
  expect(await api.digest(input)).toMatchObject({
    items: [{ id: chosen, chunks: 3, excerpt: "虚构正文-路线\n第二段" }],
  });
  expect(await api.texts(input)).toEqual({
    items: [{ id: chosen, text: "虚构正文-路线\n第二段\n第三段" }],
  });
  await db.update(materials).set({ status: "parsing" }).where(eq(materials.id, chosen));
  const [entry] = (await api.digest(input)).items;
  expect(entry?.chunks).toBe(0);
  expect(entry?.excerpt).toBeUndefined();
  expect(await api.texts(input)).toEqual({ items: [] });
});

it("处理完成却没有正文的合法材料仍返回空字符串，保持访谈读取契约", async () => {
  const id = randomUUID(),
    user_id = randomUUID();
  await db
    .insert(materials)
    .values({ id, userId: user_id, kind: "photo", status: "ready", aiUse: ["build"] });
  const api = createMaterialApi(db);
  expect(await api.digest({ user_id })).toMatchObject({ items: [{ id, chunks: 0, excerpt: "" }] });
  expect(await api.texts({ user_id, ids: [id] })).toEqual({ items: [{ id, text: "" }] });
});

it("已知材料编号和链接也不能让访谈工具读到未授权原文和照片说明", async () => {
  const user_id = randomUUID();
  const file = await document(user_id, "虚构原文", []);
  const image = await document(user_id, "虚构照片", ["match_rank"], "photo");
  await document(user_id, "not-selected", [], "link");
  const api = createMaterialApi(db, { service: materialService() });
  await expect(
    api.tool({ user_id, name: "material.read", input: { id: file } }),
  ).rejects.toMatchObject({ code: "not_found", message: "未找到材料" });
  await expect(
    api.tool({ user_id, name: "material.describe_photo", input: { id: image } }),
  ).rejects.toMatchObject({ code: "not_found", message: "未找到材料" });
  const input = { url: "https://fiction.example/not-selected", purpose: "read" };
  expect(await api.tool({ user_id, name: "material.fetch_link", input })).toMatchObject({
    output: { ok: false, reason: "blocked" },
  });
});

it("手填画像没有解析器时也能核对本人的照片，不能上传或读取他人资料", async () => {
  const userId = randomUUID();
  const photo = await document(userId, "虚构地图", [], "photo");
  await document(randomUUID(), "另一人的照片", [], "photo");
  const personal = createMaterialLibrary(db, async () => ({ userId }));
  const { app } = createApp([personal]);
  const response = await app.request("/api/materials");
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    items: [{ id: photo, kind: "photo", title: "虚构地图" }],
  });
  expect((await app.request("/api/materials/uploads", { method: "POST" })).status).toBe(404);
  const visitor = createApp([createMaterialLibrary(db, async () => null)]);
  expect((await visitor.app.request("/api/materials")).status).toBe(401);
});
