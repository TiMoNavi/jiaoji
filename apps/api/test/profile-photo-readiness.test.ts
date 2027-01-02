import { randomBytes, randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createFileApi } from "@jiaoji/file/public";
import { users } from "@jiaoji/identity/db";
import { createMaterialService, createMaterialModule } from "@jiaoji/material";
import { sha256, type MaterialStorage } from "@jiaoji/material/files";
import { createParser, createPhotoDescriber } from "@jiaoji/material/parser";
import { createMaterialApi } from "@jiaoji/material/public";
import { createApp } from "@jiaoji/server";
import { afterAll, beforeAll, afterEach, expect, it, vi } from "vitest";
import { createIdentityApi } from "./support/local/identity";
import { createMeModule } from "./support/local/me";
import { createProfileModule } from "./support/local/profile";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => memory?.pg.close());

const origin = "https://folio.example";
const original = Buffer.from([255, 216, 255, 224, 0, 16, 1, 2, 3, 255, 217]);
const variant = (width: number) => Buffer.from("RIFF0000WEBP虚构作品" + width);
const reviewUrl = "https://review.invalid/";
const parserUrl = "https://parser.invalid";
type Decision = "pending" | "pass" | "reject" | "offline" | "unknown";
function endpoints() {
  const state = { decision: "pending" as Decision, parserFails: false };
  const submissions: Buffer[] = [];
  const respond = async (url: string, init?: RequestInit) => {
    const bytes = Buffer.from(await new Request(url, init).arrayBuffer());
    if (url === parserUrl + "/image") {
      expect(bytes).toEqual(original);
      if (state.parserFails) return new Response(null, { status: 503 });
      const variants = [320, 720, 1440].map((width) => ({
        width,
        webp: variant(width).toString("base64"),
      }));
      return Response.json({ width: 1440, height: 810, face_count: 0, variants });
    }
    if (url !== reviewUrl) throw new Error("测试不连接外部服务");
    submissions.push(bytes);
    if (state.decision === "offline") return new Response(null, { status: 503 });
    return Response.json({
      caption: "虚构城市散步地图",
      alt: "城市地图",
      focus: "50% 50%",
      suggested_blocks: ["gallery"],
      moderation: state.decision,
    });
  };
  vi.stubGlobal("fetch", (url: string | URL, init?: RequestInit) => respond(String(url), init));
  return { state, submissions };
}

function memoryStore() {
  const objects = new Map<string, Buffer>();
  const storage: MaterialStorage = {
    signUpload: async (key) => ({
      url: "https://store.invalid/",
      fields: { key },
      expires_in: 300,
    }),
    head: async (key) => ({ mime: "image/jpeg", size: objects.get(key)?.length }),
    read: async (key) => {
      const value = objects.get(key);
      if (!value) throw new Error("找不到测试文件");
      return Buffer.from(value);
    },
    write: async (key, bytes) => {
      objects.set(key, Buffer.from(bytes));
    },
    delete: async (key) => {
      objects.delete(key);
    },
  };
  return { storage, objects };
}

function runtime(enabled: boolean) {
  const queue: { id: string }[] = [];
  const { storage, objects } = memoryStore();
  const reviewPhoto = enabled ? createPhotoDescriber(reviewUrl, undefined) : undefined;
  const service = createMaterialService({
    db,
    storage,
    identity: createIdentityApi(db),
    redactionKey: randomBytes(32),
    enqueue: async (job) => queue.push(job),
    parser: createParser(parserUrl, "local"),
    describePhoto: reviewPhoto ?? createPhotoDescriber(undefined, undefined),
    reviewPhoto,
  });
  const process = async () => {
    const job = queue.shift();
    if (!job) throw new Error("没有收到处理任务");
    await service.process(job);
  };
  const files = createFileApi(db, {
    storage: {
      signUpload: vi.fn(),
      size: vi.fn(),
      saveVerified: vi.fn(),
      read: vi.fn(),
      delete: vi.fn(),
      signDownload: vi.fn(),
    },
    scan: vi.fn(),
  });
  return { service, process, objects, files, materials: createMaterialApi(db, { service }) };
}

async function scene(enabled = true) {
  const mock = endpoints(),
    services = runtime(enabled);
  const owner = randomUUID(),
    handle = "map-" + owner.slice(0, 8);
  await db.insert(users).values({ id: owner, handle, displayName: "林溪" });
  const authenticate = async (request: Request) => request.headers.get("X-Test-User");
  const { files, materials } = services;
  const profile = createProfileModule(db, authenticate, origin, { files, materials });
  const me = createMeModule(db, authenticate, origin, { contactKey: "local-only".padEnd(32, ".") });
  const material = createMaterialModule(
    services.service,
    async (request) => {
      const userId = await authenticate(request);
      return userId ? { userId } : null;
    },
    origin,
  );
  const { app } = createApp([material, profile.register, me.register]);
  const send = (
    path: string,
    method = "GET",
    body?: unknown,
    viewer: string | null = owner,
    from = origin,
  ) =>
    app.request(origin + "/api/" + path, {
      method,
      headers: {
        Origin: from,
        "Content-Type": "application/json",
        ...(viewer ? { "X-Test-User": viewer } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  return { ...services, ...mock, owner, handle, send };
}
type Room = Awaited<ReturnType<typeof scene>>;

async function upload(room: Room) {
  const response = await room.send("materials/uploads", "POST", {
    kind: "photo",
    title: "城市地图",
    mime: "image/jpeg",
    size_bytes: original.length,
    sha256: sha256(original).toString("hex"),
  });
  expect(response.status).toBe(201);
  const { upload, material } = (await response.json()) as {
    upload: { fields: { key: string } };
    material: { id: string };
  };
  const id = material.id;
  room.objects.set(upload.fields.key, original);
  const path = "materials/" + id;
  const complete = () => room.send(path + "/complete", "POST");
  const attach = () =>
    room.send("me/profile/photos", "POST", {
      material_id: id,
      purpose: "gallery",
      caption: "步道作品",
      audience: "public",
    });
  const review = (viewer: string | null = room.owner, source = origin) =>
    room.send(path + "/review", "POST", undefined, viewer, source);
  expect((await complete()).status).toBe(202);
  return { id, complete, attach, review, path };
}

async function interview(room: Room) {
  const path = "me/profile/";
  const step = path + "first-step";
  const { draft_version } = (await (await room.send(step)).json()) as { draft_version: number };
  const saved = await room.send(step, "PUT", {
    draft_version,
    material_ids: [],
    interest: "绘制街区步行地图",
  });
  const { interest } = (await saved.json()) as { interest: { id: string } };
  const confirmed = await room.send(path + "facts/confirm", "POST", { facts: [interest.id] });
  expect(confirmed.status).toBe(200);
}

async function publish(room: Room, uploadId: string, attached: Response) {
  expect(attached.status).toBe(200);
  const { media_id } = (await attached.json()) as { media_id: string };
  expect(media_id).not.toBe(uploadId);
  const path = "profiles/" + room.handle + "/media/" + media_id;
  const publicRead = () => room.send(path, "GET", undefined, null);
  expect((await publicRead()).status).toBe(404);
  const result = await room.send("me/profile/publish", "POST", {
    public_page: true,
    request_id: randomUUID(),
  });
  expect(result.status).toBe(200);
  const page = await room.send("profiles/" + room.handle + "/page", "GET", undefined, null);
  const html = await page.text();
  expect(html).toContain("/api/" + path);
  expect(html).toContain("绘制街区步行地图");
  expect(html).not.toContain(uploadId);
  const image = await publicRead();
  expect(image.status).toBe(200);
  expect(image.headers.get("cache-control")).toContain("no-store");
  expect(Buffer.from(await image.arrayBuffer())).toEqual(variant(1440));
  expect((await room.send("me/profile", "DELETE")).status).toBe(200);
  expect((await publicRead()).status).toBe(404);
}

it("虚构图片从直传到审核、发布、撤回，不改数据库中的审核结论", async () => {
  const room = await scene();
  room.state.decision = "pass";
  await interview(room);
  const photo = await upload(room);
  expect((await photo.attach()).status).toBe(409);
  await room.process();
  await publish(room, photo.id, await photo.attach());
  expect(room.submissions).toEqual([variant(1440)]);
});

it.each(["parser", "reviewer"])(
  "%s 暂时出错后，原件重新确认可恢复处理，访谈不丢失",
  async (fault) => {
    const room = await scene();
    await interview(room);
    const photo = await upload(room);
    room.state.parserFails = fault === "parser";
    room.state.decision = fault === "reviewer" ? "offline" : "pass";
    await expect(room.process()).rejects.toThrow();
    expect((await photo.attach()).status).toBe(409);
    room.state.parserFails = false;
    room.state.decision = "pass";
    expect((await photo.complete()).status).toBe(202);
    await room.process();
    await publish(room, photo.id, await photo.attach());
  },
);

it("待审照片须由本人从本站发起，失败、结果不明或继续待审均不放行，稍后可重试", async () => {
  const room = await scene();
  await interview(room);
  const photo = await upload(room);
  expect((await photo.review()).status).toBe(409);
  await room.process();
  expect((await photo.review(null)).status).toBe(401);
  expect((await photo.review(room.owner, "")).status).toBe(403);
  expect((await room.send(photo.path + "/review", "POST", { moderation: "pass" })).status).toBe(
    400,
  );
  expect((await photo.review(randomUUID())).status).toBe(404);
  expect((await photo.review(room.owner, "https://other.invalid")).status).toBe(403);
  expect(room.submissions).toHaveLength(1);
  for (const result of ["offline", "unknown", "pending"] as const) {
    room.state.decision = result;
    const review = await photo.review();
    expect(review.status).toBe(result === "pending" ? 200 : 503);
    expect((await photo.attach()).status).toBe(409);
  }
  room.state.decision = "pass";
  for (let n = 0; n < 2; n++) {
    const response = await photo.review();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ moderation: "pass" });
  }
  expect(room.submissions).toEqual(Array.from({ length: 5 }, () => variant(1440)));
  await publish(room, photo.id, await photo.attach());
});

it("审核不通过不能靠多次提交改判，撤回后不再重审", async () => {
  const room = await scene();
  const photo = await upload(room);
  await room.process();
  room.state.decision = "reject";
  expect(await (await photo.review()).json()).toEqual({ moderation: "reject" });
  room.state.decision = "pass";
  expect(await (await photo.review()).json()).toEqual({ moderation: "reject" });
  expect((await photo.attach()).status).toBe(403);
  expect((await room.send(photo.path, "DELETE")).status).toBe(204);
  expect((await photo.review()).status).toBe(404);
  expect(room.submissions).toHaveLength(2);
  await room.process();
  expect(room.objects.size).toBe(0);
});

it("未配置审核器时不重跑说明服务，也不公开待审图片", async () => {
  const room = await scene(false);
  const photo = await upload(room);
  await room.process();
  expect((await photo.review()).status).toBe(503);
  expect((await photo.attach()).status).toBe(409);
  expect(room.submissions).toHaveLength(0);
});
