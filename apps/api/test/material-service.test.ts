/**
 * 材料单独部署：core 和材料服务各用自己的库和入口，经内部接口对话。材料服务在只能访问
 * 自己那几张表的数据库角色下跑，用来证明提交和读取资料不需要碰别人的表。
 */
import { randomUUID } from "node:crypto";
import { users } from "@jiaoji/identity/db";
import { type Db } from "@jiaoji/db";
import { MATERIAL_ROLE, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import { IDENTITY_INTERNAL, MATERIAL_INTERNAL } from "@jiaoji/schema";
import { internalClient, internalHandler } from "@jiaoji/service-kit";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { createMaterialService, createMaterialAgentTools } from "@jiaoji/material";
import { createMaterialServiceApp, identityClient } from "@jiaoji/material/main";

const origin = "https://jiaoji.test";
const token = "t".repeat(32);

const via = (app: Hono): typeof fetch =>
  (async (input, init) => app.request(String(input), init)) as typeof fetch;

describe("材料服务单独部署", () => {
  let core: Awaited<ReturnType<typeof createTestDb>>;
  let own: Awaited<ReturnType<typeof createTestDb>>;
  let service: ReturnType<typeof createMaterialServiceApp>;
  let materials: ReturnType<typeof internalClient<typeof MATERIAL_INTERNAL>>;
  const alice = randomUUID();
  const suspended = randomUUID();

  beforeAll(async () => {
    [core, own] = await Promise.all([createTestDb(), createTestDb()]);
    const coreDb = core.db as unknown as Db;
    const accounts = [
      { id: alice, displayName: "甲", handle: "alice" },
      { id: suspended, displayName: "暂停账号", handle: "suspended", status: "suspended" },
    ];
    // 实际部署是同一个库（materials.user_id 有外键）；材料服务的角色读不到 users
    await coreDb.insert(users).values(accounts);
    await (own.db as unknown as Db).insert(users).values(accounts);
    for (const statement of roleStatements) await own.pg.exec(statement);
    await own.pg.exec(`SET ROLE ${MATERIAL_ROLE}`);

    const coreApp = new Hono();
    const identity = internalHandler(
      IDENTITY_INTERNAL,
      createIdentityApi(coreDb, async (request) => {
        const match = /user=([\w-]+)/.exec(request.headers.get("Cookie") ?? "");
        return match?.[1] ?? null;
      }),
      token,
    );
    coreApp.post("/internal/identity/:method", (c) => identity(c.req.param("method"), c.req.raw));

    const connection = { identityUrl: "http://core", token, fetch: via(coreApp) };
    const ownDb = own.db as unknown as Db;
    service = createMaterialServiceApp({
      db: ownDb,
      service: createMaterialService({
        db: ownDb,
        storage: {} as never,
        enqueue: async () => undefined,
        identity: identityClient(connection),
      }),
      ...connection,
    });
    materials = internalClient("material", MATERIAL_INTERNAL, {
      url: "http://material",
      token,
      fetch: via(service),
    });
  }, 90_000);

  afterAll(async () => {
    await own?.pg.close();
    await core?.pg.close();
  });

  const submit = (user: string, url: string) =>
    service.request(`${origin}/api/materials/links`, {
      method: "POST",
      headers: { Cookie: `user=${user}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });

  it("提交链接走受限账号；core 经内部接口看到摘要、用上工具", async () => {
    expect((await submit(alice, "https://example.com/me")).status).toBe(202);
    const { items } = await materials.digest({ user_id: alice });
    expect(items).toMatchObject([{ url: "https://example.com/me", status: "uploaded" }]);
    expect((await materials.texts({ user_id: alice, ids: [items[0]!.id] })).items).toEqual([]);

    const list = createMaterialAgentTools(materials).find(
      (tool) => tool.auditName === "material.list",
    )!;
    const context = {} as Parameters<typeof list.run>[2];
    const result = await list.run({ userId: alice } as never, {}, context);
    expect(result).toMatchObject({ items: [{ id: items[0]!.id }] });
    // 材料服务的账号读不了账号表
    expect(
      await (own.db as unknown as Db)
        .select()
        .from(users)
        .catch(() => "denied"),
    ).toBe("denied");
  });

  it("账号状态来自 core；业务错误原样带回调用方", async () => {
    expect((await submit(suspended, "https://example.com/suspended")).status).toBe(403);
    await expect(materials.avatarImage({ user_id: alice, id: randomUUID() })).rejects.toMatchObject(
      { code: "not_found" },
    );
  });
});
