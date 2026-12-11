import { randomBytes, randomUUID, createDecipheriv } from "node:crypto";
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import { materialRedactions, outbox, users } from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import { createApp } from "../src/app";
import { createMaterialModule, createMaterialService, createMaterialTools } from "../src/materials";
import { createMaterialRedactor, sha256 } from "../src/materials/files";
import { normalizeLink, resolvePublicHost } from "../src/materials/fetch";

describe("材料网络和遮蔽", () => {
  it("只规范化公开 HTTP(S) URL，拒绝本机、保留网络和混合 DNS 回答", async () => {
    expect(normalizeLink("HTTPS://Example.COM/path?ref=main&utm_source=x#title").href).toBe(
      "https://example.com/path?ref=main",
    );
    expect(() => normalizeLink("file:///public.txt")).toThrow();
    for (const host of [
      "localhost",
      "127.0.0.1",
      "10.0.0.1",
      "192.168.0.1",
      "::1",
      "169.254.1.1",
      "2001:db8::1",
    ]) {
      await expect(resolvePublicHost(host)).rejects.toMatchObject({ reason: "blocked" });
    }
    const resolve = vi.fn().mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.1", family: 4 },
    ]);
    await expect(resolvePublicHost("example.com", resolve)).rejects.toMatchObject({
      reason: "blocked",
    });
  });

  it("重复原值使用同一编号，数据库只保存带身份绑定的密文", () => {
    const key = randomBytes(32);
    const materialId = randomUUID();
    const redactor = createMaterialRedactor(key, materialId);
    const original = "sample@example.com";
    expect(
      redactor.text(`邮箱 ${original} ${original}，微信号：example_wechat，电话 13800000000`),
    ).toBe("邮箱 [邮箱1] [邮箱1]，微信号：[微信号1]，电话 [手机号1]");
    const entry = redactor.entries().find(({ kind }) => kind === "email");
    if (!entry) throw new Error("缺少邮件遮蔽记录");
    const ciphertext = Buffer.from(entry.valueCiphertext);
    const decipher = createDecipheriv("aes-256-gcm", key, ciphertext.subarray(1, 13));
    decipher.setAAD(Buffer.from(`${materialId}:[邮箱1]:email`));
    decipher.setAuthTag(ciphertext.subarray(13, 29));
    expect(
      Buffer.concat([decipher.update(ciphertext.subarray(29)), decipher.final()]).toString(),
    ).toBe(original);
  });
});

describe("材料路由与工具", () => {
  let pg: Awaited<ReturnType<typeof createTestDb>>["pg"];
  let testDb: Awaited<ReturnType<typeof createTestDb>>["db"];
  const owner = { userId: randomUUID() };
  const other = { userId: randomUUID() };
  const upload = Buffer.from("%PDF-test fixture");
  const queue: { id: string }[] = [];
  let service: ReturnType<typeof createMaterialService>;

  beforeAll(async () => {
    ({ pg, db: testDb } = await createTestDb());
    await testDb.insert(users).values([
      { id: owner.userId, displayName: "材料所有者", ageBand: "adult" },
      { id: other.userId, displayName: "其他人", ageBand: "adult" },
    ]);
    const objects = new Map<string, Buffer>();
    service = createMaterialService({
      db: testDb as unknown as Db,
      redactionKey: randomBytes(32),
      storage: {
        signUpload: async (key) => ({
          url: "https://object.example.com/",
          fields: { key },
          expires_in: 300,
        }),
        head: async () => ({ mime: "application/pdf", size: upload.length }),
        read: async (key) => Buffer.from(objects.get(key) ?? upload),
        write: async (key, bytes) => {
          objects.set(key, Buffer.from(bytes));
        },
        delete: async (key) => {
          objects.delete(key);
        },
      },
      enqueue: async (job) => queue.push(job),
      parser: {
        document: async () => ({
          pages: [{ page: 2, text: "简历。联系 test@example.com。电话 13800000000。" }],
        }),
        image: async () => {
          throw new Error("未提交图片");
        },
      },
      readLink: async () => ({
        title: "公开仓库",
        text: "使用 TypeScript",
        points: ["TypeScript"],
        description: "项目说明",
        platform: "github",
        cover: null,
        backlinks: [],
      }),
    });
  }, 20_000);
  afterAll(async () => pg.close());

  it("直传确认、解析、授权读取和撤回沿同一状态流完成", async () => {
    const { app } = createApp([
      createMaterialModule(service, async (request) =>
        request.headers.has("test-owner") ? owner : null,
      ),
    ]);
    expect((await app.request("/api/materials")).status).toBe(401);
    const submitted = await app.request("/api/materials/uploads", {
      method: "POST",
      headers: { "test-owner": "1", "content-type": "application/json" },
      body: JSON.stringify({
        kind: "file",
        title: "示例",
        sha256: sha256(upload).toString("hex"),
        mime: "application/pdf",
        size_bytes: upload.length,
      }),
    });
    expect(submitted.status).toBe(201);
    const { material } = (await submitted.json()) as { material: { id: string } };
    const { id } = material;
    expect(
      (
        await app.request(`/api/materials/${id}/complete`, {
          method: "POST",
          headers: { "test-owner": "1" },
        })
      ).status,
    ).toBe(202);
    expect(queue.pop()).toEqual({ id });
    await service.process({ id });
    const tools = createMaterialTools(service);
    const result = await tools["material.read"](owner, { id });
    expect(result.chunks).toEqual([
      { seq: 0, locator: { page: 2 }, text: "简历。联系 [邮箱1]。电话 [手机号1]。" },
    ]);
    await expect(tools["material.read"](other, { id })).rejects.toMatchObject({
      code: "not_found",
    });
    expect(await testDb.select().from(materialRedactions)).toHaveLength(2);
    expect((await testDb.select().from(outbox)).map((entry) => entry.payload)).toContainEqual({
      material_id: id,
      user_id: owner.userId,
      status: "ready",
    });
    await service.withdraw(owner, id);
    await service.process({ id });
    await expect(tools["material.read"](owner, { id })).rejects.toMatchObject({
      code: "not_found",
    });
    expect(await testDb.select().from(materialRedactions)).toHaveLength(0);
  });

  it("MCP 只能读取已登记的链接，共享缓存不授予其他用户访问权限", async () => {
    const url = "https://github.com/octocat/Hello-World";
    const tools = createMaterialTools(service);
    expect(await tools["material.fetch_link"](owner, { url, purpose: "read" })).toMatchObject({
      ok: false,
      reason: "blocked",
    });
    const created = await service.submitLink(owner, url);
    await service.process({ id: created.id });
    expect(await tools["material.fetch_link"](owner, { url, purpose: "read" })).toMatchObject({
      ok: true,
      platform: "github",
      material_id: created.id,
      points: ["TypeScript"],
      verification: "submitted",
    });
    expect(await tools["material.fetch_link"](other, { url, purpose: "read" })).toMatchObject({
      ok: false,
      reason: "blocked",
    });
  });
});
