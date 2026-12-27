import { randomBytes, randomUUID, createDecipheriv } from "node:crypto";
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import { conversations } from "@jiaoji/agent/db";
import { materials, media, materialRedactions } from "@jiaoji/material/db";
import { userAvatars, users } from "@jiaoji/identity/db";
import { outbox } from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import { eq } from "drizzle-orm";
import { createInterviewAvatar } from "./support/local/me";
import { createMeModule } from "./support/local/me";
import { UiDirective } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { createMaterialModule, createMaterialService, createMaterialTools } from "@jiaoji/material";
import { createMaterialRedactor, sha256 } from "@jiaoji/material/files";
import { normalizeLink, resolvePublicHost } from "@jiaoji/material/fetch";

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
  const objects = new Map<string, Buffer>();
  const queue: { id: string }[] = [];
  let service: ReturnType<typeof createMaterialService>;

  beforeAll(async () => {
    ({ pg, db: testDb } = await createTestDb());
    await testDb.insert(users).values([
      { id: owner.userId, displayName: "材料所有者" },
      { id: other.userId, displayName: "其他人" },
    ]);
    objects.clear();
    service = createMaterialService({
      identity: createIdentityApi(testDb as unknown as Db),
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
    // 签发了表单却没有上传文件时，浏览器仍能查状态，助手不能声称已收到。
    expect(await service.list(owner)).toContainEqual(expect.objectContaining({ id }));
    expect((await service.list(owner, true)).some((m) => m.id === id)).toBe(false);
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

  async function interview() {
    const id = randomUUID(),
      conversationId = randomUUID(),
      origin = "https://example.org";
    const db = testDb as unknown as Db;
    const auth = async () => owner.userId;
    const me = createMeModule(db, auth, origin, { contactKey: randomBytes(32).toString("hex") });
    const avatar = createInterviewAvatar(
      db,
      auth,
      origin,
      async (userId, id, purpose) => service.avatarImage({ userId }, id, purpose),
      me.setAvatar,
    );
    const { app } = createApp([me.register, avatar.register]);
    await db
      .insert(conversations)
      .values({ userId: owner.userId, id: conversationId, module: "profile" });
    await db.insert(materials).values([
      { id, userId: owner.userId, kind: "photo", status: "parsing", title: "photo.jpg" },
      { userId: other.userId, kind: "photo", status: "ready", title: "photo.jpg" },
    ]);
    return { db, app, avatar, conversationId, id, origin };
  }

  async function photoForInterview() {
    const { db, app, avatar, conversationId, id, origin } = await interview();
    const key = `media/${id}/small.webp`;
    const bytes = Buffer.from("RIFF0000WEBPtest");
    objects.set(key, bytes);
    await db.insert(media).values({
      materialId: id,
      moderation: "pending",
      variants: { variants: [{ width: 320, key }] },
    });
    const select = { conversation_id: conversationId, material_id: id };
    const save = (source = origin, others_confirmed = false) =>
      app.request("/api/me/avatar/material", {
        method: "POST",
        headers: { Origin: source, "Content-Type": "application/json" },
        body: JSON.stringify({ ...select, others_confirmed }),
      });
    expect((await save()).status).toBe(409);
    await db.update(materials).set({ status: "ready" }).where(eq(materials.id, id));
    await expect(service.avatarImage(other, id)).rejects.toMatchObject({ code: "not_found" });
    return { db, app, avatar, conversationId, id, bytes, select, save };
  }

  it("访谈只给本人预览，保存前重新检查会话、审核和多人确认", async () => {
    const { db, app, avatar, conversationId, id, bytes, select, save } = await photoForInterview();
    const emitUi = vi.fn(
      async (d: unknown) =>
        UiDirective.parse({ ...(d as object), directive_id: randomUUID() }).directive_id,
    );
    await avatar.tool.run({ ...owner, conversationId, turn: 1 }, { id }, { emitUi });
    expect(emitUi).toHaveBeenCalledWith(
      expect.objectContaining({ tool: "ui.confirm_avatar", args: expect.objectContaining(select) }),
    );
    const preview = await app.request(
      `/api/me/avatar/material/${id}?conversation_id=${conversationId}`,
    );
    expect(Buffer.from(await preview.arrayBuffer())).toEqual(bytes);
    expect((await save("https://other.example.org")).status).toBe(403);
    expect(await db.select().from(userAvatars)).toHaveLength(0);
    expect((await save()).status).toBe(409);
    await db
      .update(media)
      .set({ moderation: "pass", faceCount: 2 })
      .where(eq(media.materialId, id));
    expect((await save()).status).toBe(422);
    expect((await save(undefined, true)).status).toBe(200);
    expect(Buffer.from((await db.select().from(userAvatars))[0]!.bytes)).toEqual(bytes);
    await db.update(media).set({ moderation: "reject" }).where(eq(media.materialId, id));
    expect((await save()).status).toBe(403);
    await db.update(materials).set({ status: "withdrawn" }).where(eq(materials.id, id));
    expect((await save()).status).toBe(404);
    await db
      .update(conversations)
      .set({ deletedAt: new Date() })
      .where(eq(conversations.id, conversationId));
    expect((await save()).status).toBe(403);
  });
});
