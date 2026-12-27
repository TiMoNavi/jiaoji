import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createFileApi, eraseFiles } from "@jiaoji/file/public";
import type { FileStorage } from "@jiaoji/file/storage";
import { userAvatars, users } from "@jiaoji/identity/db";
import { createMaterialService } from "@jiaoji/material";
import { materials, media } from "@jiaoji/material/db";
import type { MaterialStorage } from "@jiaoji/material/files";
import { createMaterialApi, eraseMaterials } from "@jiaoji/material/public";
import { ProposeInput } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createIdentityApi } from "./support/local/identity";
import { createMeModule } from "./support/local/me";
import { createProfileModule } from "./support/local/profile";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const origin = "https://example.invalid";
const owner = randomUUID();
const handle = "lushan";
const photoId = randomUUID();
const key = `media/${photoId}/0.webp`;
const synthetic = Buffer.from("RIFF0000WEBP虚构照片");
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  await db.insert(users).values({ id: owner, displayName: "陆杉", handle });
  await db.insert(userAvatars).values({
    userId: owner,
    contentType: "image/jpeg",
    bytes: Buffer.from([255, 216, 255, 224]),
    updatedAt: new Date(1),
  });
  // 本人可以选择不授权 AI 使用的图片，不会因此授权 AI。
  await db
    .insert(materials)
    .values({ userId: owner, id: photoId, kind: "photo", status: "ready", aiUse: [] });
  await db.insert(media).values({
    materialId: photoId,
    moderation: "pending",
    faceCount: 1,
    variants: { keys: [key], variants: [{ width: 320, key }] },
  });
}, 60000);
afterAll(async () => memory?.pg.close());

function storage() {
  const materialStore: MaterialStorage = {
    signUpload: vi.fn(),
    head: vi.fn(),
    delete: vi.fn(),
    write: vi.fn(),
    read: vi.fn(async (name: string) => {
      if (name !== key) throw new Error("不得读取原件");
      return synthetic;
    }),
  };
  const fileStore: FileStorage = {
    signUpload: vi.fn(),
    size: vi.fn(),
    saveVerified: vi.fn(),
    read: vi.fn(),
    delete: vi.fn(),
    signDownload: vi.fn(),
  };
  const source = createMaterialService({
    db,
    identity: createIdentityApi(db),
    storage: materialStore,
    enqueue: vi.fn(),
  });
  return {
    fileStore,
    materialStore,
    source,
    files: createFileApi(db, { storage: fileStore, scan: vi.fn() }),
    materials: createMaterialApi(db, { service: source }),
  };
}

async function fixture() {
  const modules = storage();
  const auth = async (request: Request) => request.headers.get("X-Test-User");
  const profile = createProfileModule(db, auth, origin, {
    files: modules.files,
    materials: modules.materials,
  });
  const me = createMeModule(db, auth, origin, {
    contactKey: "test-contact-key-0123456789-0123456789",
  });
  const { app } = createApp([profile.register, me.register]);
  const text = "画城市步行地图";
  const ops = [
    { op: "add", block: "cover", text, quote: text, origin: "said", value: { headline: text } },
  ];
  await profile.service.propose(owner, ProposeInput.parse({ ops }), {
    actor: "ai",
    userTexts: async () => [text],
  });
  const publish = () => profile.service.publish(owner, true);
  await publish();
  const attach = () =>
    app.request("/api/me/profile/photos", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json", "X-Test-User": owner },
      body: JSON.stringify({ material_id: photoId, purpose: "avatar", audience: "public" }),
    });
  const legacy = () => app.request("/api/avatars/" + handle + "?v=1");
  const read = (path: string, viewer?: string) =>
    app.request(path, { headers: viewer ? { "X-Test-User": viewer } : {} });
  return { ...modules, publish, attach, legacy, read };
}

it("跨服务读取不复制图片；审核未过保留旧头像，换图后禁读旧头像，撤回原材料即停用新图", async () => {
  const { attach, legacy, read, publish, source, files, fileStore, materialStore } =
    await fixture();
  expect((await legacy()).status).toBe(200);
  expect((await attach()).status).toBe(409);
  expect((await legacy()).status).toBe(200);
  await db.update(media).set({ moderation: "pass" }).where(eq(media.materialId, photoId));
  const response = await attach();
  expect(response.status).toBe(200);
  const { media_id: id } = (await response.json()) as { media_id: string };
  expect(id).not.toBe(photoId);
  const draft = "/api/me/profile/media/" + id;
  const published = "/api/profiles/" + handle + "/media/" + id;
  expect((await legacy()).status).toBe(404);
  expect((await read(published)).status).toBe(404);
  expect(Buffer.from(await (await read(draft, owner)).arrayBuffer())).toEqual(synthetic);
  await publish();
  const summary = await (await read("/api/profiles/" + handle + "/page")).text();
  expect(summary).toContain(published);
  expect(summary).not.toContain(photoId);
  expect(summary).not.toContain(key);
  expect(Buffer.from(await (await read(published)).arrayBuffer())).toEqual(synthetic);
  await source.withdraw({ userId: owner }, photoId);
  expect((await read(published)).status).toBe(404);
  expect((await read(draft, owner)).status).toBe(404);
  expect((await legacy()).status).toBe(404);
  await eraseFiles(db, fileStore, owner);
  await eraseMaterials(db, materialStore, owner);
  await expect(files.readPhoto({ user_id: owner, id, purpose: "avatar" })).rejects.toMatchObject({
    code: "not_found",
  });
  expect(fileStore.saveVerified).not.toHaveBeenCalled();
  expect(fileStore.signDownload).not.toHaveBeenCalled();
  expect(materialStore.delete).toHaveBeenCalledWith(key);
});
