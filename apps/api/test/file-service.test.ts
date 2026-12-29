/**
 * 附件（18 第 5 节）：在文件进程里仅授予附件模块的表，项目看板经原内部接口使用附件。
 * 谁能传、谁能撤由看板判断；内容对不上、带病毒的过不了。
 */
import { type Db } from "@jiaoji/db";
import { roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import { eraseFiles } from "@jiaoji/file/public";
import { createFileServiceApp } from "@jiaoji/file/main";
import { zipEntries } from "@jiaoji/file/inspect";
import type { FileStorage } from "@jiaoji/file/storage";
import { events } from "@jiaoji/event/db";
import { eventMembers } from "@jiaoji/signup/db";
import { users } from "@jiaoji/identity/db";
import { EMPTY_EVENT_INFO, FILE_INTERNAL } from "@jiaoji/schema";
import { AppError, createApp } from "@jiaoji/server";
import { internalClient } from "@jiaoji/service-kit";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createActivityModule } from "./support/local/activity";

const token = "a".repeat(32);
const origin = "http://web.test";

/** 一个只有一条记录的 ZIP 中央目录，flags 第 0 位是“加密” */
function zip(name: string, flags = 0) {
  const entry = Buffer.alloc(46 + name.length);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(flags, 8);
  entry.writeUInt32LE(10, 24);
  entry.writeUInt16LE(name.length, 28);
  entry.write(name, 46);
  const head = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(head.length, 16);
  return Buffer.concat([head, entry, end]);
}

let core: Awaited<ReturnType<typeof createTestDb>>;
let own: Awaited<ReturnType<typeof createTestDb>>;
let app: ReturnType<typeof createApp>["app"];
let storage: FileStorage;
const objects = new Map<string, Buffer>();
const signed: { key: string; size: number }[] = [];
const [host, ming, hong] = [randomUUID(), randomUUID(), randomUUID()];
let eventId: string;
let board: string;
let entry: string;

const call = (userId: string, method: string, path: string, body?: unknown) =>
  app.request(`${origin}/api/events/${eventId}/activities${path}`, {
    method,
    headers: { Origin: origin, "Content-Type": "application/json", "X-Test-User": userId },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const files = async (userId: string) =>
  (
    (await (await call(userId, "GET", `/${board}/files`)).json()) as {
      files: {
        id: string;
        name: string;
        uploader_name: string;
        superseded: boolean;
        removable: boolean;
      }[];
    }
  ).files;

/** 占位、把字节放进对象存储、完成；返回完成那一步的状态码 */
async function upload(userId: string, name: string, bytes: Buffer) {
  const started = await call(userId, "POST", `/${board}/entries/${entry}/files`, {
    name,
    size: bytes.length,
  });
  if (started.status !== 201) return { status: started.status, id: "" };
  const { id } = (await started.json()) as { id: string };
  objects.set(signed.at(-1)!.key, bytes);
  const done = await call(userId, "POST", `/${board}/files/${id}/complete`);
  return { status: done.status, id };
}

let duringScan: (() => Promise<void>) | undefined;
async function setup() {
  core = await createTestDb();
  own = await createTestDb();
  const db = core.db as unknown as Db;
  await db.insert(users).values(
    [host, ming, hong].map((id, i) => ({
      id,
      displayName: ["主办", "小明", "小红"][i]!,
      handle: `p${id.slice(0, 8)}`,
    })),
  );
  const [event] = await db
    .insert(events)
    .values({ info: { ...EMPTY_EVENT_INFO, title: "场" }, status: "published", createdBy: host })
    .returning();
  eventId = event!.id;
  await db.insert(eventMembers).values([
    { eventId, userId: host, role: "organizer", state: "active" },
    { eventId, userId: ming, state: "active" },
    { eventId, userId: hong, state: "active" },
  ]);
  for (const statement of roleStatements) await own.pg.exec(statement);
  await own.pg.exec("SET ROLE jiaoji_file");

  prepareApp(db);
  await submitBoard();
}

function prepareApp(db: Db) {
  storage = {
    async signUpload(key, size) {
      signed.push({ key, size });
      return { url: "http://bucket", fields: { key } };
    },
    size: async (key) => objects.get(key)?.length ?? null,
    read: async (key) => objects.get(key)!,
    saveVerified: async (key, bytes) => void objects.set(key, Buffer.from(bytes)),
    signDownload: async (key, name) => `http://bucket/${key}?name=${encodeURIComponent(name)}`,
    delete: async (key) => void objects.delete(key),
  };
  const fileApp = createFileServiceApp({
    db: own.db as unknown as Db,
    storage,
    scan: async (bytes) => {
      await duringScan?.();
      if (bytes.includes("EICAR")) {
        throw new AppError("validation_failed", "文件没有通过安全扫描");
      }
    },
    identityUrl: "http://identity",
    fetch: async () => {
      throw new Error("板块已核对用户，附件操作不能再请求其他服务");
    },
    token,
  });
  const activity = createActivityModule(db, async (r) => r.headers.get("X-Test-User"), origin, {
    files: internalClient("file", FILE_INTERNAL, {
      url: "http://file",
      token,
      fetch: (async (input, init) => fileApp.request(String(input), init)) as typeof fetch,
    }),
  });
  app = createApp([activity.register]).app;
}
async function submitBoard() {
  board = ((await (await call(host, "POST", "", { kind: "board" })).json()) as { id: string }).id;
  const submitted = await call(ming, "POST", `/${board}/actions`, {
    action: "submit",
    input: { title: "项目", summary: "", url: "" },
    request_id: randomUUID(),
  });
  entry = ((await submitted.json()) as { data: { entries: { id: string }[] } }).data.entries[0]!.id;
}

async function tearDown() {
  await core?.pg.close();
  await own?.pg.close();
}

async function uploadOwnership() {
  const pdf = Buffer.from("%PDF-1.7 hello");
  const mine = await upload(ming, "说明.pdf", pdf);
  expect(mine.status).toBe(204);
  expect((await upload(hong, "插队.pdf", pdf)).status).toBe(403);
  const seen = await files(hong);
  expect(seen).toMatchObject([{ name: "说明.pdf", uploader_name: "小明", removable: false }]);
  const link = await call(hong, "GET", `/${board}/files/${mine.id}`);
  const target = ((await link.json()) as { url: string }).url;
  expect(target).toBe(`/api/events/${eventId}/activities/${board}/files/${mine.id}/download`);
  expect((await call(hong, "DELETE", `/${board}/files/${mine.id}`)).status).toBe(403);
  expect((await files(ming))[0]!.removable).toBe(true);
}

async function checkDownloads() {
  const { id } = (await files(ming))[0]!;
  const path = `/${board}/files/${id}/download`;
  const request = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL(String(input));
    expect(url.origin).toBe("http://bucket");
    const bytes = objects.get(url.pathname.slice(1))!;
    return new Response(new Uint8Array(bytes), {
      headers: { "content-type": "text/html", "content-length": String(bytes.length) },
    });
  });
  try {
    const response = await call(hong, "GET", path);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/octet-stream");
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await response.text()).toBe("%PDF-1.7 hello");
    expect((await call(randomUUID(), "GET", path)).status).toBe(404);
    expect((await call(host, "PATCH", `/${board}`, { open: false, version: 0 })).status).toBe(200);
    expect((await call(hong, "GET", path)).status).toBe(404);
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]![1]?.redirect).toBe("error");
  } finally {
    request.mockRestore();
    await call(host, "PATCH", `/${board}`, { open: true, version: 1 });
  }
}

async function closeDuringScan() {
  const initial = objects.size;
  duringScan = async () => {
    const result = await call(host, "PATCH", `/${board}`, { open: false, version: 2 });
    expect(result.status).toBe(200);
  };
  try {
    expect((await upload(ming, "闭幕草图.txt", Buffer.from("不能发布"))).status).toBe(404);
    expect(objects.size).toBe(initial);
  } finally {
    duringScan = undefined;
    await call(host, "PATCH", `/${board}`, { open: true, version: 3 });
  }
  expect((await files(ming)).map((file) => file.name)).toEqual(["说明.pdf"]);
}

async function keepRevisions() {
  expect((await upload(ming, "说明.pdf", Buffer.from("%PDF-1.7 v2"))).status).toBe(204);
  expect((await files(ming)).map((file) => file.superseded)).toEqual([true, false]);
}

async function rejectInvalid() {
  const before = objects.size;
  expect((await upload(ming, "假的.pdf", Buffer.from("MZ exe"))).status).toBe(422);
  expect((await upload(ming, "毒.txt", Buffer.from("EICAR"))).status).toBe(422);
  expect((await upload(ming, "密.zip", zip("a.txt", 1))).status).toBe(422);
  expect((await upload(ming, "脚本.exe", Buffer.from("x"))).status).toBe(422);
  expect(objects.size).toBe(before);
  expect(zipEntries(zip("word/document.xml"))).toEqual(["word/document.xml"]);
  expect((await upload(ming, "稿.docx", zip("word/document.xml"))).status).toBe(204);
}

async function limitAttachments() {
  for (const n of [1, 2, 3]) {
    expect((await upload(ming, `${n}.txt`, Buffer.from("ok"))).status).toBe(204);
  }
  expect((await upload(ming, "6.txt", Buffer.from("ok"))).status).toBe(409);
}

async function eraseUploads() {
  await eraseFiles(own.db as unknown as Db, storage, hong);
  expect((await files(host)).length).toBeGreaterThan(0);
  await eraseFiles(own.db as unknown as Db, storage, ming);
  expect(await files(host)).toEqual([]);
  expect(objects.size).toBe(0);
  await upload(host, "主办.txt", Buffer.from("ok"));
  expect((await call(host, "DELETE", `/${board}`)).status).toBe(204);
  expect(objects.size).toBe(0);
  await expect(own.pg.query("select * from activity.activities")).rejects.toThrow(
    /permission denied/,
  );
  await expect(own.pg.query("select * from material.materials")).rejects.toThrow(
    /permission denied/,
  );
}

describe("项目附件", { timeout: 30000 }, () => {
  beforeAll(setup, 90_000);
  afterAll(tearDown);
  it("本人能传，别的成员能看能下不能传也不能撤", uploadOwnership);
  it("下载逐次核对登录态和板块权限，签名和文件名不在页面链接里", checkDownloads);
  it("扫描时看板被关闭，已检查的副本也不能发布或留下，原稿仍在", closeDuringScan);
  it("同名再传是新版本，旧的保留并标出来", keepRevisions);
  it("内容对不上、带病毒、加密压缩包都过不了，也不留下对象", rejectInvalid);
  it("每个项目最多 5 个", limitAttachments);
  it("账号注销删掉本人传的；删板块清掉全部", eraseUploads);
});
