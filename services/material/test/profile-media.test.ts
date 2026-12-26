import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { AppError } from "@jiaoji/server";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { materials, media } from "../src/db";
import type { MaterialStorage } from "../src/files";
import { createMaterialService } from "../src/service";
import { createMaterialApi } from "../src/public";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

async function fixture() {
  const user_id = randomUUID(),
    id = randomUUID();
  const photo = { user_id, id };
  const variants = [320, 1440, 720].map((width) => ({ width, key: `media/${id}/${width}.webp` }));
  await db.insert(materials).values({ id, userId: user_id, kind: "photo", status: "ready" });
  await db
    .insert(media)
    .values({ materialId: id, moderation: "pass", variants: { variants }, faceCount: 2 });
  const read = vi.fn<MaterialStorage["read"]>(async (key) =>
    Buffer.from("RIFF0000WEBP" + key.split("/").at(-1)),
  );
  const storage: MaterialStorage = {
    read,
    write: vi.fn(),
    head: vi.fn(),
    delete: vi.fn(),
    signUpload: vi.fn(),
  };
  const service = createMaterialService({
    db,
    storage,
    identity: { cards: vi.fn() },
    enqueue: vi.fn(),
  });
  return { photo, read, api: createMaterialApi(db, { service }) };
}

it("保留原头像规格，作品、经历和照片墙取大图，超限回退到次大图", async () => {
  const { photo, read, api } = await fixture();
  for (const purpose of ["avatar", undefined] as const) {
    await api.avatarImage({ ...photo, purpose });
    expect(read).toHaveBeenLastCalledWith(expect.stringContaining("/320.webp"), 256 * 1024);
  }
  for (const purpose of ["project", "experience", "gallery"] as const) {
    const image = await api.avatarImage({ ...photo, purpose });
    expect(image.face_count).toBe(2);
    expect(image.approved_for).toBe(purpose);
    expect(read).toHaveBeenLastCalledWith(expect.stringContaining("/1440.webp"), 1024 * 1024);
  }
  read.mockRejectedValueOnce(new AppError("payload_too_large", "样例超过限制"));
  await api.avatarImage({ ...photo, purpose: "project" });
  expect(read).toHaveBeenLastCalledWith(expect.stringContaining("/720.webp"), 1024 * 1024);
});

it("处理失败、撤回、借用他人的图、待审和未通过一律不得上主页", async () => {
  const { photo, read, api } = await fixture();
  const input = { ...photo, purpose: "gallery" as const };
  await expect(api.avatarImage({ ...input, user_id: randomUUID() })).rejects.toMatchObject({
    code: "not_found",
  });
  for (const moderation of [null, "pending", "reject"]) {
    await db.update(media).set({ moderation }).where(eq(media.materialId, photo.id));
    await expect(api.avatarImage(input)).rejects.toMatchObject({
      code: moderation === "reject" ? "forbidden" : "conflict",
    });
  }
  await db.update(media).set({ moderation: "pass" }).where(eq(media.materialId, photo.id));
  for (const status of ["failed", "parsing", "withdrawn"]) {
    await db.update(materials).set({ status }).where(eq(materials.id, photo.id));
    await expect(api.avatarImage(input)).rejects.toMatchObject({
      code: status === "withdrawn" ? "not_found" : "conflict",
    });
  }
  expect(read).not.toHaveBeenCalled();
});

it("不是 WebP、存储失败和越界对象不得返回原图或其他人的图片", async () => {
  const { photo, read, api } = await fixture();
  const input = { ...photo, purpose: "experience" as const };
  read.mockResolvedValueOnce(Buffer.from("不是图片"));
  await expect(api.avatarImage(input)).rejects.toMatchObject({ code: "conflict" });
  read.mockRejectedValueOnce(new Error("样例存储不可用"));
  await expect(api.avatarImage(input)).rejects.toMatchObject({ code: "unavailable" });
  await db
    .update(media)
    .set({ variants: { variants: [{ width: 900, key: `media/${randomUUID()}/0.webp` }] } })
    .where(eq(media.materialId, photo.id));
  await expect(api.avatarImage(input)).rejects.toMatchObject({ code: "not_found" });
  expect(read).toHaveBeenCalledTimes(2);
});

it("取图期间撤回原件，完成中的读取也不再返回旧字节", async () => {
  const { photo, api, read } = await fixture();
  read.mockImplementationOnce(async () => {
    await db.update(materials).set({ status: "withdrawn" }).where(eq(materials.id, photo.id));
    return Buffer.from("RIFF0000WEBP虚构样例");
  });
  await expect(api.avatarImage({ ...photo, purpose: "gallery" })).rejects.toMatchObject({
    code: "not_found",
  });
});
