import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { files } from "../src/db";
import { createFileApi } from "../src/public";
import type { FileStorage } from "../src/storage";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());
const original = Buffer.from("原件");
const changed = Buffer.from("新件");
const base = Date.parse("2027-05-02T11:00:00.000Z");
const deadline = new Date(base + 60000).toISOString();

function objectsForTest() {
  const objects = new Map<string, Buffer>();
  const storage = {
    signUpload: vi.fn<FileStorage["signUpload"]>(async (key) => ({
      url: "https://upload.invalid",
      fields: { key },
    })),
    size: vi.fn<FileStorage["size"]>(async (key) => objects.get(key)?.length ?? null),
    read: vi.fn<FileStorage["read"]>(async (key) => objects.get(key)!),
    saveVerified: vi.fn<FileStorage["saveVerified"]>(async (key, bytes) => {
      objects.set(key, Buffer.from(bytes));
    }),
    signDownload: vi.fn<FileStorage["signDownload"]>(
      async (key) => "https://internal.invalid/" + key,
    ),
    delete: vi.fn<FileStorage["delete"]>(async (key) => {
      objects.delete(key);
    }),
  };
  return { objects, storage };
}

function fixture() {
  const { objects, storage } = objectsForTest();
  let instant = base;
  const clock = () => new Date(instant);
  const setTime = (value: number) => {
    instant = value;
  };
  const scan = vi.fn<(body: Buffer) => Promise<void>>(async () => undefined);
  const api = createFileApi(db, { storage, scan, clock });
  const scope = randomUUID(),
    uploader_id = randomUUID(),
    admission_id = randomUUID();
  const input = {
    scope,
    uploader_id,
    admission_id,
    event_id: randomUUID(),
    slot: randomUUID(),
    team_name: "水纹队",
    name: "说明.txt",
    size: original.length,
  };
  const put = async (name = input.name, bytes = original) => {
    const ticket = await api.reserve({ ...input, name });
    objects.set(ticket.fields.key!, bytes);
    return { scope, id: ticket.id, uploader_id, key: ticket.fields.key! };
  };
  const available = async () => (await api.list({ scope })).files;
  const records = () => db.select().from(files).where(eq(files.scope, scope));
  return { api, scan, objects, storage, input, put, setTime, available, records };
}

it("占位前后各自核对截止时间，签发失败不占名额，不残留待传记录", async () => {
  const { api, storage, setTime, input, records } = fixture();
  const reserve = () => api.reserve({ ...input, deadline });
  storage.signUpload.mockRejectedValueOnce(new Error("网络不可用"));
  await expect(reserve()).rejects.toMatchObject({ code: "unavailable" });
  expect(await records()).toEqual([]);
  storage.signUpload.mockImplementationOnce(async () => {
    setTime(base + 60000);
    return { url: "https://upload.invalid", fields: {} };
  });
  await expect(reserve()).rejects.toMatchObject({ code: "conflict" });
  await expect(reserve()).rejects.toMatchObject({ code: "conflict" });
  expect(storage.signUpload).toHaveBeenCalledTimes(2);
  expect(await records()).toEqual([]);
});

it("30 分钟的待传期限独立于下一次上传。未就绪一律无法下载，错误上传者不得检查", async () => {
  const { api, input, put, setTime, available, scan } = fixture();
  const attempt = await put();
  await expect(api.upload({ ...attempt, uploader_id: randomUUID() })).rejects.toMatchObject({
    code: "forbidden",
  });
  expect((await api.upload(attempt)).admission_id).toBe(input.admission_id);
  await expect(api.link(attempt)).rejects.toMatchObject({ code: "not_found" });
  setTime(base + 30 * 60000 + 1);
  await expect(api.complete(attempt)).rejects.toMatchObject({ code: "conflict" });
  expect(await available()).toEqual([]);
  expect(scan).not.toHaveBeenCalled();
});

it("扫描通过后仍须重新授权才可发布，不能在截止时刻转正", async () => {
  const { api, put, setTime, available, records } = fixture();
  const request = await put();
  await api.inspect(request);
  expect(await available()).toEqual([]);
  await expect(api.link(request)).rejects.toMatchObject({ code: "not_found" });
  setTime(base + 60000);
  await expect(api.complete({ ...request, deadline, inspected: true })).rejects.toMatchObject({
    code: "conflict",
  });
  expect((await records())[0]!.status).not.toBe("ready");
});

it("只能下载检查时的字节。重用上传地址不能替换已发布内容", async () => {
  const { api, objects, put, storage, scan } = fixture();
  const attempt = await put();
  const result = await api.complete(attempt);
  objects.set(attempt.key, changed);
  await api.link(attempt);
  const approvedKey = storage.signDownload.mock.lastCall![0];
  expect(approvedKey).not.toBe(attempt.key);
  expect(objects.get(approvedKey)).toEqual(original);
  expect(await api.complete(attempt)).toEqual(result);
  expect(scan).toHaveBeenCalledOnce();
});

it("扫描中撤下文件不会凭空复活，已在展示的旧版本仍可用", async () => {
  const { api, put, scan, available, objects } = fixture();
  const first = await put();
  await api.complete(first);
  const replacement = await put();
  scan.mockImplementationOnce(async () => {
    await api.remove(replacement);
  });
  await expect(api.complete(replacement)).rejects.toMatchObject({ code: "not_found" });
  expect(await available()).toMatchObject([{ id: first.id, superseded: false }]);
  expect(objects.size).toBe(1);
});

it("同名上传顺序按开始时间，迟到的旧稿不抢回当前版本，并行重试不给自己标旧", async () => {
  const { api, put, available, objects } = fixture();
  const first = await put(),
    latest = await put("说明.txt", changed);
  await Promise.all([api.complete(latest), api.complete(latest)]);
  await api.complete(first);
  const all = await available();
  expect(all).toHaveLength(2);
  expect(all.find((row) => row.id === first.id)?.superseded).toBe(true);
  expect(all.find((row) => row.id === latest.id)?.superseded).toBe(false);
  expect(objects.size).toBe(2);
});

it("同名多次失败不挤占其他文件名，五种名称上限不能绕过", async () => {
  const { api, input, put } = fixture();
  await Promise.all([put(), put(), put()]);
  for (const n of [1, 2, 3, 4]) await put(n + ".txt");
  await expect(api.reserve({ ...input, name: "6.txt" })).rejects.toMatchObject({
    code: "conflict",
  });
});

it("保存检查副本中断可重试，不用重填项目或删除已有版本", async () => {
  const { api, available, put, storage } = fixture();
  const attempt = await put();
  storage.saveVerified.mockRejectedValueOnce(new Error("模拟网络中断"));
  await expect(api.complete(attempt)).rejects.toMatchObject({ code: "unavailable" });
  expect(await available()).toEqual([]);
  await api.complete(attempt);
  expect(await available()).toHaveLength(1);
});

it("读到的实际大小与声明不一致时不检查、不发布", async () => {
  const { api, put, storage, scan, available } = fixture();
  const attempt = await put();
  storage.read.mockResolvedValueOnce(Buffer.from("内容长度不同"));
  await expect(api.complete(attempt)).rejects.toMatchObject({ code: "conflict" });
  expect(await available()).toEqual([]);
  expect(scan).not.toHaveBeenCalled();
});

it("只能放弃本场本人的未发布上传。并发完成成功后迟到的取消不能再把附件删掉", async () => {
  const { api, put, input, objects, available } = fixture();
  const first = await put();
  await api.inspect(first);
  const cancel = {
    scope: first.scope,
    id: first.id,
    uploader_id: first.uploader_id,
    event_id: input.event_id,
  };
  await api.cancel({ ...cancel, event_id: randomUUID() });
  await api.cancel({ ...cancel, uploader_id: randomUUID() });
  expect(objects.size).toBe(1);
  await api.cancel(cancel);
  expect(objects.size).toBe(0);
  await expect(api.complete(first)).rejects.toMatchObject({ code: "not_found" });
  const current = await put();
  await api.complete(current);
  await api.cancel({ ...cancel, id: current.id });
  expect(await available()).toMatchObject([{ id: current.id }]);
  expect(objects.size).toBe(1);
});
