/** 文件进程在独立内存库运行。模拟账号服务和对象存储，不访问网络。 */
import { createHash, randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { MATERIAL_ROLE, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import {
  createFileServiceApp,
  fileErasers,
  identityClient,
  type FileServiceOptions,
} from "@jiaoji/file/main";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { users } from "@jiaoji/identity/db";
import { createMaterialService } from "@jiaoji/material";
import {
  FILE_INTERNAL,
  IDENTITY_INTERNAL,
  MATERIAL_INTERNAL,
  MATERIAL_TOOLS,
  TOOL_INTERNAL,
} from "@jiaoji/schema";
import { remoteTools } from "@jiaoji/server";
import { internalClient, internalGuard, internalHandler } from "@jiaoji/service-kit";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const origin = "https://jiaoji.test";
const fileUrl = "http://file:4011";
const identityUrl = "http://identity:4002";
const alice = randomUUID();
const suspended = randomUUID();
const author = randomUUID();
const filename = "画册.txt";
const content = Buffer.from("纸桥搭建者");
const mime = "text/plain";
const hash = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");
const secrets = {
  file: randomUUID(),
  profile: randomUUID(),
  match: randomUUID(),
  agent: randomUUID(),
};
const callers = Object.fromEntries(Object.entries(secrets).map(([name, key]) => [name, hash(key)]));
const token = (caller: keyof typeof secrets) => caller + "." + secrets[caller];

let accounts: Awaited<ReturnType<typeof createTestDb>>;
let own: Awaited<ReturnType<typeof createTestDb>>;
let options: FileServiceOptions;
let app: ReturnType<typeof createFileServiceApp>;
const jobs = new Set<string>();
const removeMaterial = vi.fn(async (_key: string) => {});
const unused = async () => {
  throw new Error("没有安排这次存储操作");
};

const via = (service: Hono, url: string): typeof fetch =>
  (async (input, init) => {
    if (new URL(String(input)).origin !== url) throw new Error("不应转发到其他进程");
    return service.request(String(input), init);
  }) as typeof fetch;

function identityApp(db: Db) {
  const service = new Hono();
  const identity = createIdentityApi(db, async (request) => {
    const match = /user=([\w-]+)/.exec(request.headers.get("Cookie") ?? "");
    return match?.[1] ?? null;
  });
  const guard = internalGuard("identity", "api", { token: randomUUID(), callers });
  const handle = internalHandler(IDENTITY_INTERNAL, identity, guard);
  service.post("/internal/identity/:method", (c) => handle(c.req.param("method"), c.req.raw));
  return service;
}

function prepareFileApp(db: Db, identity: Hono): FileServiceOptions {
  const connection = { identityUrl, token: token("file"), fetch: via(identity, identityUrl) };
  const materials = createMaterialService({
    db,
    identity: identityClient(connection),
    enqueue: async ({ id }) => jobs.add(id),
    redactionKey: Buffer.alloc(32, 1),
    storage: {
      signUpload: async (key) => ({ url: "https://bucket.test", fields: { key }, expires_in: 300 }),
      head: async () => ({ size: content.length, mime }),
      read: async () => content,
      write: unused,
      delete: removeMaterial,
    },
    parser: {
      document: async () => ({ pages: [{ page: 1, text: "纸桥搭建者，邮箱 demo@example.org" }] }),
      image: unused,
    },
  });
  return {
    ...connection,
    db,
    origin,
    callers,
    materials,
    scan: unused,
    storage: {
      signUpload: unused,
      signDownload: unused,
      size: unused,
      read: unused,
      saveVerified: unused,
      delete: unused,
    },
  };
}

beforeAll(async () => {
  accounts = await createTestDb();
  own = await createTestDb();
  const accountDb = accounts.db as unknown as Db;
  await accountDb.insert(users).values([
    { id: alice, displayName: "甲", handle: "alice" },
    { id: author, displayName: "写作者", handle: "author" },
    { id: suspended, displayName: "暂停账号", handle: "suspended", status: "suspended" },
  ]);
  for (const statement of roleStatements) await own.pg.exec(statement);
  await own.pg.exec(`CREATE ROLE file_test NOLOGIN;
    GRANT jiaoji_file, ${MATERIAL_ROLE} TO file_test; SET ROLE file_test`);
  options = prepareFileApp(own.db as unknown as Db, identityApp(accountDb));
  app = createFileServiceApp(options);
}, 90_000);

afterAll(async () => {
  await own?.pg.close();
  await accounts?.pg.close();
});

const at = (caller: keyof typeof secrets) => ({
  url: fileUrl,
  token: token(caller),
  fetch: via(app, fileUrl),
});
const materialApi = () => internalClient("material", MATERIAL_INTERNAL, at("profile"));
const fileApi = () => internalClient("file", FILE_INTERNAL, at("profile"));
const send = (user: string, path: string, input?: object) =>
  app.request(origin + "/api/materials" + path, {
    method: "POST",
    headers: { Cookie: "user=" + user, "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(input),
  });

async function listViaTools(userId: string) {
  const provider = internalClient("tools", TOOL_INTERNAL, at("agent"));
  const tools = await remoteTools([provider])();
  expect(tools.map((tool) => tool.auditName)).toEqual(MATERIAL_TOOLS.map((tool) => tool.name));
  const list = tools.find((tool) => tool.auditName === "material.list")!;
  const owner = { userId, conversationId: randomUUID(), turn: 1 };
  return list.run(owner, {}, { emitUi: unused });
}

it("只授予材料表权限仍可提交链接、读取摘要和调用材料工具，不能读账号和附件表", async () => {
  await own.pg.exec(`SET ROLE ${MATERIAL_ROLE}`);
  try {
    const url = "https://example.com/me";
    expect((await send(alice, "/links", { url })).status).toBe(202);
    const materials = materialApi();
    const { items } = await materials.digest({ user_id: alice });
    expect(items).toMatchObject([{ url, status: "uploaded" }]);
    const id = items[0]!.id;
    expect(jobs.has(id)).toBe(true);
    expect((await materials.texts({ user_id: alice, ids: [id] })).items).toEqual([]);
    expect(await listViaTools(alice)).toMatchObject({ items: [{ id }] });
    await expect(own.pg.query("SELECT * FROM identity.users")).rejects.toThrow(/permission denied/);
    await expect(own.pg.query("SELECT * FROM file.files")).rejects.toThrow(/permission denied/);
  } finally {
    await own.pg.exec("SET ROLE file_test");
  }
});

it("登录人和状态仍取自账号服务，保留未登录、暂停账号和材料不存在的原错误", async () => {
  expect((await app.request(origin + "/api/materials")).status).toBe(401);
  expect((await send(suspended, "/links", { url: "https://example.com/suspended" })).status).toBe(
    403,
  );
  await expect(
    materialApi().avatarImage({ user_id: alice, id: randomUUID() }),
  ).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(own.pg.query("SELECT * FROM identity.users")).rejects.toThrow(/permission denied/);
  await expect(own.pg.query("SELECT * FROM contact.contact_channels")).rejects.toThrow(
    /permission denied/,
  );
});

it("同一端口按模块和用途鉴权，找人服务和缺少凭据的调用方均无权读取", async () => {
  const forbidden = async (path: string, caller?: keyof typeof secrets) => {
    const response = await app.request(fileUrl + "/internal/" + path, {
      method: "POST",
      headers: caller ? { authorization: "Bearer " + token(caller) } : {},
      body: "{}",
    });
    expect(response.status).toBe(401);
  };
  for (const path of ["file/list", "material/digest", "tools/list"]) {
    await forbidden(path, "match");
    await forbidden(path);
  }
  await forbidden("file/list", "profile");
  await forbidden("tools/list", "profile");
  await forbidden("material/digest", "agent");
  expect(
    (await app.request(origin + "/api/internal/material/digest", { method: "POST" })).status,
  ).toBe(404);
});

const upload = {
  kind: "file",
  title: filename,
  mime,
  size_bytes: content.length,
  sha256: hash(content),
};

it("保留材料请求体、文件大小、类型和审核来源限制", async () => {
  expect((await send(alice, "/links", { url: "x".repeat(8200) })).status).toBe(413);
  for (const override of [{ size_bytes: 20 * 1024 ** 2 + 1 }, { mime: "text/unknown" }])
    expect((await send(alice, "/uploads", { ...upload, ...override })).status).toBe(422);
  const denied = await app.request(origin + "/api/materials/" + randomUUID() + "/review", {
    method: "POST",
    headers: { Origin: "https://other.test", Cookie: "user=" + alice },
  });
  expect(denied.status).toBe(403);
});

async function submittedDocument() {
  const created = await send(author, "/uploads", upload);
  expect(created.status).toBe(201);
  const {
    material: { id },
  } = (await created.json()) as { material: { id: string } };
  expect((await send(alice, "/" + id + "/complete")).status).toBe(404);
  expect((await send(author, "/" + id + "/complete")).status).toBe(202);
  expect(jobs.has(id)).toBe(true);
  await options.materials!.process({ id });
  const texts = (user_id: string) => materialApi().texts({ user_id, ids: [id] });
  const result = await texts(author);
  expect(result.items[0]?.text).toContain("纸桥搭建者");
  expect(JSON.stringify(result)).not.toContain("demo@example.org");
  expect(await texts(alice)).toEqual({ items: [] });
  return id;
}

function deletion(userId: string) {
  const id = randomUUID();
  const payload = JSON.stringify({ user_id: userId, requested_at: new Date().toISOString() });
  const fields = [
    "id",
    id,
    "topic",
    "account.deletion_requested",
    "key",
    userId,
    "payload",
    payload,
  ];
  const groups: string[] = [];
  const stream = {
    xgroup: async (_verb: string, _key: string, name: string) => groups.push(name),
    xautoclaim: async () => ["0-0", []],
    xreadgroup: async () => [["local", [[id, fields]]]],
    xack: async () => 1,
    xpending: async () => [],
  };
  const consumers = fileErasers(
    options,
    { delete: removeMaterial },
    stream as unknown as Parameters<typeof fileErasers>[2],
  );
  return { consumers, groups };
}

async function clearSeparately(userId: string, photoId: string, documentId: string) {
  const { consumers, groups } = deletion(userId);
  for (const consumer of consumers) await consumer.ensureGroup();
  expect(groups).toEqual(["file-erase", "material-erase"]);
  const photo = { user_id: userId, id: photoId, purpose: "avatar" as const };
  const material = () => materialApi().texts({ user_id: userId, ids: [documentId] });
  await consumers[0]!.poll();
  await expect(fileApi().readPhoto(photo)).rejects.toMatchObject({ code: "not_found" });
  expect((await material()).items).toHaveLength(1);
  await consumers[1]!.poll();
  expect((await material()).items).toEqual([]);
  for (const consumer of consumers) await consumer.poll();
  expect(removeMaterial).toHaveBeenCalledTimes(1);
  expect(removeMaterial).toHaveBeenCalledWith("uploads/" + userId + "/" + documentId + "/original");
}

it("文件进程处理上传和解析，按原消费组继续清理，核验账号且重放不重复删除", async () => {
  const documentId = await submittedDocument();
  const photo = { user_id: author, purpose: "avatar" as const };
  const source = { material_id: randomUUID() };
  const { id } = await fileApi().savePhoto({ ...photo, ...source });
  for (const consumer of deletion(author).consumers) await consumer.poll();
  expect(await fileApi().readPhoto({ ...photo, id })).toEqual(source);
  expect((await materialApi().digest({ user_id: author })).items).toHaveLength(1);
  expect(removeMaterial).not.toHaveBeenCalled();
  await (accounts.db as unknown as Db)
    .update(users)
    .set({ status: "deleting" })
    .where(eq(users.id, author));
  await clearSeparately(author, id, documentId);
});
