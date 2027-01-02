import { randomBytes, randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { users } from "@jiaoji/identity/db";
import { createMaterialService } from "@jiaoji/material";
import { sha256, type MaterialStorage } from "@jiaoji/material/files";
import { createPhotoDescriber } from "@jiaoji/material/parser";
import { createApp } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createIdentityApi } from "./identity";
import { createLocalMedia } from "./media";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

const origin = "https://page.invalid";
const variant = Buffer.from("RIFF0000WEBP虚构照片");
const photo = Buffer.from([255, 216, 255, 224, 0, 16, 255, 217]);
const account = async (req: Request) => req.headers.get("X-Test-User");

function memoryStorage() {
  const objects = new Map<string, Buffer>();
  const types = new Map<string, string>();
  const storage: MaterialStorage = {
    signUpload: async (key, mime) => {
      types.set(key, mime);
      return { url: "https://storage.invalid", fields: { key }, expires_in: 60 };
    },
    head: async (key) => ({ mime: types.get(key), size: objects.get(key)?.length }),
    read: async (key) => {
      const bytes = objects.get(key);
      if (!bytes) throw new Error("测试对象不存在");
      return Buffer.from(bytes);
    },
    write: async (key, bytes) => void objects.set(key, Buffer.from(bytes)),
    delete: async (key) => void objects.delete(key),
  };
  return { storage, objects };
}

function materials(reviewer: boolean) {
  const { storage, objects } = memoryStorage();
  const queue: { id: string }[] = [];
  const describe = createPhotoDescriber(undefined, undefined);
  const service = createMaterialService({
    db,
    storage,
    identity: createIdentityApi(db),
    redactionKey: randomBytes(32),
    enqueue: async (job) => queue.push(job),
    parser: {
      document: async (bytes) => ({ pages: [{ page: 1, text: bytes.toString("utf8") }] }),
      image: async () => ({
        width: 320,
        height: 240,
        face_count: 1,
        variants: [{ width: 320, webp: variant.toString("base64") }],
      }),
    },
    describePhoto: describe,
    reviewPhoto: reviewer
      ? async (bytes) => {
          expect(bytes).toEqual(variant);
          return { ...(await describe(bytes)), moderation: "pass" };
        }
      : undefined,
  });
  return { service, objects, queue };
}

async function register() {
  const id = randomUUID();
  await db.insert(users).values({ id, displayName: "方舟", handle: "map-" + id.slice(0, 8) });
  return id;
}

async function scene(source?: ReturnType<typeof materials>) {
  const user = await register();
  const local = createLocalMedia(db, account, origin, { materials: source });
  const { app } = createApp([local.devStorage, local.profile.register, ...local.materialRoutes]);
  const send = (
    path: string,
    method = "GET",
    body?: unknown,
    as: string | null = user,
    from = origin,
  ) =>
    app.request("https://api.invalid/api/" + path, {
      method,
      headers: {
        Origin: from,
        "Content-Type": "application/json",
        ...(as ? { "X-Test-User": as } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  const attach = (material_id: string, as: string | null = user) =>
    send("me/profile/photos", "POST", { purpose: "avatar", material_id }, as);
  return { ...local, user, send, attach };
}

async function upload(source: ReturnType<typeof materials>, kind: "file" | "photo") {
  const original = kind === "photo" ? photo : Buffer.from("我为虚构社团手绘了一张地图");
  const room = await scene(source);
  expect(room.materialTools.length).toBeGreaterThan(0);
  const response = await room.send("materials/uploads", "POST", {
    kind,
    title: "虚构地图",
    mime: kind === "photo" ? "image/jpeg" : "text/plain",
    size_bytes: original.length,
    sha256: sha256(original).toString("hex"),
  });
  expect(response.status).toBe(201);
  const { material, upload } = (await response.json()) as {
    material: { id: string };
    upload: { fields: { key: string } };
  };
  const id = material.id;
  source.objects.set(upload.fields.key, original);
  const path = "materials/" + id;
  expect((await room.send(path + "/complete", "POST")).status).toBe(202);
  expect(source.queue).toEqual([{ id }]);
  return { ...room, id, path, process: () => source.service.process(source.queue[0]!) };
}

async function processed(reviewer: boolean) {
  const room = await upload(materials(reviewer), "photo");
  expect((await room.attach(room.id)).status).toBe(409);
  await room.process();
  expect((await room.attach(room.id)).status).toBe(409);
  return room;
}

it("本机未配置材料时仍能手填，不能上传或选用未审核的图片", async () => {
  const room = await scene();
  expect(room.materialTools).toEqual([]);
  expect((await room.send("materials/uploads", "POST", {})).status).toBe(404);
  expect((await room.attach(randomUUID())).status).toBe(503);
  expect((await room.send("me/profile/first-step")).status).toBe(200);
});

it("同一材料服务处理虚构文档，快填只能选择本人处理完成的文件", async () => {
  const room = await upload(materials(false), "file");
  const path = "me/profile/first-step";
  const step = () => room.send(path);
  const { draft_version } = (await (await step()).json()) as { draft_version: number };
  const choose = () => room.send(path, "PUT", { draft_version, material_ids: [room.id] });
  expect((await choose()).status).toBe(422);
  await room.process();
  const saved = await choose();
  expect(saved.status).toBe(200);
  expect(await saved.json()).toMatchObject({
    material_ids: [room.id],
    materials: [{ id: room.id, status: "ready", kind: "file" }],
  });
  const viewer = await register();
  const other = await room.send(path, "GET", undefined, viewer);
  expect(other.status).toBe(200);
  expect(await other.json()).toMatchObject({ materials: [] });
  const denied = await room.send(
    path,
    "PUT",
    { draft_version: 0, material_ids: [room.id] },
    viewer,
  );
  expect(denied.status).toBe(422);
  expect((await room.send(room.path, "DELETE")).status).toBe(204);
  expect(await (await step()).json()).toMatchObject({ materials: [] });
});

it("有材料处理器但没有审核器时，照片保持待审", async () => {
  const room = await processed(false);
  expect((await room.send(room.path + "/review", "POST")).status).toBe(503);
  expect((await room.attach(room.id)).status).toBe(409);
});

it("配置材料后按页面来源和本人审核，用同一服务选图、读处理图和撤回", async () => {
  const room = await processed(true);
  const review = room.path + "/review";
  expect(
    (await room.send(review, "POST", undefined, room.user, "https://other.invalid")).status,
  ).toBe(403);
  expect((await room.send(review, "POST", undefined, null)).status).toBe(401);
  expect((await room.send(review, "POST")).status).toBe(200);
  expect((await room.attach(room.id, await register())).status).toBe(404);
  const attached = await room.attach(room.id);
  expect(attached.status).toBe(200);
  const { media_id } = (await attached.json()) as { media_id: string };
  expect(media_id).not.toBe(room.id);
  const path = "me/profile/media/" + media_id;
  expect((await room.send(path, "GET", undefined, null)).status).toBe(401);
  const image = await room.send(path);
  expect(image.status).toBe(200);
  expect(image.headers.get("cache-control")).toContain("no-store");
  expect(Buffer.from(await image.arrayBuffer())).toEqual(variant);
  expect((await room.send(room.path, "DELETE")).status).toBe(204);
  expect((await room.send(path)).status).toBe(404);
});
