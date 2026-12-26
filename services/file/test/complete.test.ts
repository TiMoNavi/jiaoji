import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { AppError } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createFileApi } from "../src/public";

let testDb: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  testDb = await createTestDb();
}, 60_000);
afterAll(async () => testDb?.pg.close());

function uploads() {
  const body = Buffer.from("草稿");
  const storage = {
    signUpload: async (key: string) => ({ url: `https://upload.test/${key}`, fields: {} }),
    read: async () => body,
    size: async () => body.length,
    signDownload: vi.fn(async () => "https://download.test/attachment"),
    delete: vi.fn(async () => undefined),
  };
  const scan = vi.fn(async () => undefined);
  let now = Date.parse("2026-12-01T00:00:00Z");
  const api = createFileApi(testDb.db as unknown as Db, {
    storage,
    scan,
    clock: () => new Date(now),
  });
  const input = {
    scope: randomUUID(),
    slot: randomUUID(),
    event_id: randomUUID(),
    uploader_id: randomUUID(),
    team_name: null,
    name: "草稿.txt",
    size: body.length,
  };
  const elapse = (ms: number) => {
    now += ms;
  };
  return { storage, scan, api, input, elapse };
}

it("扫描服务短暂失效时不开放下载，恢复后可重试，已经完成的文件不再扫描", async () => {
  const { storage, scan, api, input } = uploads();
  const { id } = await api.reserve(input);
  const { scope, uploader_id } = input;
  const upload = { id, scope, uploader_id };
  scan.mockRejectedValueOnce(new AppError("unavailable", "扫描暂不可用"));
  await expect(api.complete(upload)).rejects.toThrow("扫描暂不可用");
  expect(storage.delete).not.toHaveBeenCalled();
  expect(await api.list({ scope })).toEqual({ files: [] });
  await expect(api.link({ scope, id })).rejects.toThrow("没有这个附件");
  expect(storage.signDownload).not.toHaveBeenCalled();
  const ready = await api.complete(upload);
  expect(ready).toMatchObject({ id, uploader_id, superseded: false, name: input.name });
  expect(await api.complete(upload)).toEqual(ready);
  expect(scan).toHaveBeenCalledTimes(2);
  expect(await api.link({ scope, id })).toEqual({ url: "https://download.test/attachment" });
});

it("新上传只清理同板块中超过 30 分钟的待传文件，正好 30 分钟仍保留", async () => {
  const { storage, api, input, elapse } = uploads();
  const { id } = await api.reserve(input);
  elapse(30 * 60 * 1000);
  await api.reserve({ ...input, name: "版本二.txt" });
  expect(storage.delete).not.toHaveBeenCalled();
  elapse(1);
  await api.reserve({ ...input, scope: randomUUID() });
  expect(storage.delete).not.toHaveBeenCalled();
  await api.reserve({ ...input, name: "版本三.txt" });
  expect(storage.delete).toHaveBeenCalledExactlyOnceWith(`attachments/${input.scope}/${id}`);
});
