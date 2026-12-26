import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { FILE_INTERNAL } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createFileApi, eraseFiles } from "../src/public";
import type { FileStorage } from "../src/storage";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

function fixture() {
  const storage: FileStorage = {
    signUpload: vi.fn(),
    read: vi.fn(),
    saveVerified: vi.fn(),
    size: vi.fn(),
    signDownload: vi.fn(),
    delete: vi.fn(),
  };
  const api = createFileApi(db, { storage, scan: vi.fn() });
  const photo = { user_id: randomUUID(), material_id: randomUUID(), purpose: "project" as const };
  return { storage, api, photo };
}

it("同一张作品换用时生成新编号，不能通过普通附件或下载签名取图", async () => {
  const { api, photo, storage } = fixture();
  const first = await api.savePhoto(photo);
  const next = await api.savePhoto(photo);
  expect(first.id).not.toBe(photo.material_id);
  expect(next.id).not.toBe(first.id);
  expect(Object.keys(first)).toEqual(["id"]);
  const item = { id: first.id, purpose: photo.purpose };
  const input = { user_id: photo.user_id, ...item };
  expect(await api.readPhoto(input)).toEqual({ material_id: photo.material_id });
  expect(await api.checkPhotos({ user_id: photo.user_id, items: [item] })).toEqual({});
  await expect(api.link({ scope: photo.user_id, id: first.id })).rejects.toMatchObject({
    code: "not_found",
  });
  expect(storage.signDownload).not.toHaveBeenCalled();
  expect(storage.saveVerified).not.toHaveBeenCalled();
  expect(FILE_INTERNAL.savePhoto.input.safeParse({ ...photo, purpose: "document" }).success).toBe(
    false,
  );
  expect(
    FILE_INTERNAL.savePhoto.input.safeParse({ ...photo, src: "https://external.invalid/a" })
      .success,
  ).toBe(false);
});

it("每个引用复查归属与用途，混进一张不符合的图也不能过，注销只删自己的映射", async () => {
  const { api, photo, storage } = fixture();
  const user_id = photo.user_id;
  const other = randomUUID();
  const first = { ...(await api.savePhoto(photo)), purpose: photo.purpose };
  const second = { ...(await api.savePhoto({ ...photo, user_id: other })), purpose: photo.purpose };
  const third = { ...first, purpose: "avatar" as const };
  const missing = { code: "not_found" };
  for (const item of [second, third, { id: randomUUID(), purpose: photo.purpose }]) {
    await expect(api.readPhoto({ user_id, ...item })).rejects.toMatchObject(missing);
    await expect(api.checkPhotos({ user_id, items: [first, item] })).rejects.toMatchObject(missing);
  }
  await eraseFiles(db, storage, user_id);
  await eraseFiles(db, storage, user_id);
  await expect(api.readPhoto({ user_id, ...first })).rejects.toMatchObject(missing);
  expect(await api.readPhoto({ user_id: other, ...second })).toEqual({
    material_id: photo.material_id,
  });
});
