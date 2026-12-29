import { test } from "node:test";
import { equal, ok } from "node:assert/strict";
import { tsImport } from "tsx/esm/api";
import { verifyProtectedSchemas, verifyRestrictedLogin } from "./permissions-database.mjs";
import { isolatedLaunch, verifyMethods } from "./permissions-process.mjs";

const login = { username: "fixture_reader", role: "jiaoji_match" };

function memorySql(pg) {
  return async (strings, ...params) => {
    const query = strings.reduce((text, part, i) => text + "$" + i + part);
    const result = await pg.query(query, params);
    return result.rows;
  };
}

async function asReader(pg, work) {
  await pg.exec("SET SESSION AUTHORIZATION fixture_reader");
  try {
    return await work();
  } finally {
    await pg.exec("SET SESSION AUTHORIZATION postgres");
  }
}

async function verifyMemory(pg) {
  const { roleStatements } = await tsImport("../../../packages/db/src/roles.ts", import.meta.url);
  for (const statement of roleStatements) await pg.exec(statement);
  await pg.exec("CREATE ROLE fixture_reader LOGIN; GRANT jiaoji_match TO fixture_reader");
  const sql = memorySql(pg);
  const [{ name }] = await sql`SELECT current_database() AS name`;
  const identity = () => verifyRestrictedLogin(sql, login, name);
  const permissions = () => verifyProtectedSchemas(sql, login.username);
  ok(await asReader(pg, identity), "本人登录应通过");
  ok(await asReader(pg, permissions), "已迁移的联调表应全部存在且受限");
  ok(await permissions(), "分库所有者也能按找人身份核对权限");
  await pg.exec("SET ROLE fixture_reader");
  equal(await identity(), false, "当前角色相同仍须核对原登录");
  await pg.exec("RESET ROLE");
  for (const scope of [
    "USAGE ON SCHEMA contact",
    "SELECT ON material.material_redactions",
    "SELECT (message) ON contact.contact_grants",
    "SELECT (bytes) ON contact.contact_qr_codes",
  ]) {
    await pg.exec("GRANT " + scope + " TO fixture_reader");
    equal(await asReader(pg, permissions), false, "遗漏了不应获得的读取权限");
    await pg.exec("REVOKE " + scope + " FROM fixture_reader");
    ok(await asReader(pg, permissions), "收回额外权限后应通过");
  }
  await pg.exec("CREATE ROLE extra_group NOLOGIN; GRANT extra_group TO fixture_reader");
  equal(await asReader(pg, identity), false, "多余的组角色应被识别");
  await pg.exec("ALTER TABLE contact.contact_grants RENAME COLUMN message TO missing_field");
  equal(await asReader(pg, permissions), false, "目标列不存在时不能当作成功拒绝");
}

test("只在内存按本轮迁移和角色核对本人登录、整表、单列和跨库代查", async () => {
  const { createTestDb } = await tsImport("../../../packages/db/src/testing.ts", import.meta.url);
  const { pg } = await createTestDb();
  try {
    await verifyMemory(pg);
  } catch (error) {
    if (error.code === "ERR_ASSERTION") throw error;
    throw new Error("内存联调的角色或权限元数据核验执行失败");
  } finally {
    await pg.close();
  }
});

const fixture = {
  ports: { match: 101, event: 102, contact: 103, identity: 104, profile: 105, file: 106 },
  tokens: { match: "own-service", contact: "another-service" },
  logins: { match: { url: "own-store" }, contact: { url: "other-store", password: "other-pass" } },
  shared: { AUTH_PUBLIC_ORIGIN: "site", REDIS_URL: "cache", INTERNAL_CALLER_HASHES: "hashes" },
  contactKey: "fixture-contact-only",
};

test("找人启动只接收自己的联调配置，混入其他密钥或更换登录时拒绝", () => {
  const address = "http://127.0.0.1:";
  const env = {
    ...fixture.shared,
    EVENT_CONSUMERS_ENABLED: "1",
    CONTACT_SERVICE_URL: address + "103",
    EVENT_SERVICE_URL: address + "102",
    IDENTITY_SERVICE_URL: address + "104",
    PROFILE_SERVICE_URL: address + "105",
    DATABASE_URL: fixture.logins.match.url,
    SERVICE_TOKEN: fixture.tokens.match,
    MATCH_PORT: "101",
    DEEPSEEK_API_KEY: "e2e",
    DEEPSEEK_BASE_URL: address + "9",
  };
  ok(isolatedLaunch("match", env, fixture));
  for (const extra of [
    { DATABASE_URL: fixture.logins.contact.url },
    { SERVICE_TOKEN: fixture.tokens.contact },
    { CONTACT_ENCRYPTION_KEY: fixture.contactKey },
    { MATERIAL_REDACTION_KEY: "fixture" },
    { SERVICE_TOKEN_API: "fixture" },
    { extra: "fixture" },
  ])
    equal(isolatedLaunch("match", { ...env, ...extra }, fixture), false);
});

function fakeResponse(mode) {
  return async (url, { body }) => {
    if (mode !== "all-denied" && url.endsWith("/pendingIntroductions")) {
      const [user_id] = JSON.parse(body).user_ids;
      const item = { user_id, count: 0, with_message: 0, without_message: 0 };
      if (mode === "extra") item.message = "fixture";
      return Response.json({ items: [item] });
    }
    if (mode === "open" && url.endsWith("/contactImage")) return Response.json({});
    if (mode === "bad-input") return Response.json({}, { status: 400 });
    return Response.json({ error: "未授权" }, { status: 401 });
  };
}

test("仅允许合成的积压计数，错误凭据、错误参数或夹带正文不能算通过", async () => {
  ok(await verifyMethods(fakeResponse("valid"), fixture));
  for (const mode of ["all-denied", "extra", "open", "bad-input"]) {
    equal(await verifyMethods(fakeResponse(mode), fixture), false);
  }
});
