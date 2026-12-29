import { createTestDb } from "@jiaoji/db/testing";
import { roleStatements } from "@jiaoji/db/roles";
import type { Db } from "@jiaoji/db";
import { afterAll, beforeAll, expect, it } from "vitest";
import { checkMatchDatabase, checkMatchEnvironment } from "../src/isolation";

it("正常找人进程只拿到自己的凭据、本机联调参数与调用方摘要", () => {
  expect(() =>
    checkMatchEnvironment({
      DATABASE_URL: "fixture",
      REDIS_URL: "fixture",
      DEEPSEEK_API_KEY: "fixture",
      SERVICE_TOKEN: "fixture",
      INTERNAL_CALLER_HASHES: "fixture",
      JIAOJI_AGENT_DEV_TOKEN: "fixture",
      CONTACT_SERVICE_URL: "https://contact.invalid",
    }),
  ).not.toThrow();
});

it.each([
  "CONTACT_ENCRYPTION_KEY",
  "MATERIAL_REDACTION_KEY",
  "DB_PASSWORD_MATCH",
  "DB_PASSWORD_OTHER",
  "SERVICE_TOKEN_API",
  "SERVICE_TOKEN_CONTACT",
  "APP_CONTACT_DATABASE_URL",
  "APP_MATCH_DATABASE_URL",
  "E2E_DATABASE_URL",
  "POSTGRES_PASSWORD",
])("收到不属于找人的配置 %s 时停止启动，不在错误中回显值", (name) => {
  const start = () => checkMatchEnvironment({ [name]: "fictional-private-value" });
  expect(start).toThrow("找人进程收到不应持有");
  expect(start).not.toThrow("fictional-private-value");
});

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  for (const statement of roleStatements) await memory.pg.exec(statement);
  await memory.pg.exec(`
    CREATE ROLE alternate_reader LOGIN;
    CREATE ROLE missing_access LOGIN;
    CREATE ROLE privileged_reader LOGIN;
    CREATE ROLE inherited_reader LOGIN NOINHERIT;
    CREATE ROLE material_reader LOGIN;
    GRANT jiaoji_match TO alternate_reader, privileged_reader, material_reader;
    GRANT USAGE ON SCHEMA match TO inherited_reader;
    GRANT jiaoji_contact TO inherited_reader;
    GRANT USAGE ON SCHEMA contact TO privileged_reader;
    GRANT SELECT ON ALL TABLES IN SCHEMA material TO material_reader;
  `);
}, 60_000);
afterAll(async () => memory?.pg.close());

async function asLogin(role: string) {
  await memory.pg.exec("SET SESSION AUTHORIZATION " + role);
  try {
    await checkMatchDatabase(db);
  } finally {
    // PGlite 的 RESET SESSION AUTHORIZATION 不恢复初始管理员。
    await memory.pg.exec("SET SESSION AUTHORIZATION postgres");
  }
}

it("按实际连接权限识别非默认的找人登录名", async () => {
  await expect(asLogin("alternate_reader")).resolves.toBeUndefined();
  await expect(asLogin("missing_access")).rejects.toThrow("权限配置不正确");
});

it("管理员或仅临时切到找人角色的管理员都不能启动", async () => {
  await expect(checkMatchDatabase(db)).rejects.toThrow("权限配置不正确");
  await memory.pg.exec("SET ROLE jiaoji_match");
  try {
    await expect(checkMatchDatabase(db)).rejects.toThrow("权限配置不正确");
  } finally {
    await memory.pg.exec("RESET ROLE");
  }
});

it.each(["privileged_reader", "inherited_reader", "material_reader"])(
  "无论直接取得、可切换还是只获表读取权限，均拒绝 %s",
  async (role) => {
    await expect(asLogin(role)).rejects.toThrow("权限配置不正确");
  },
);

it("数据库核验失败时不回显连接信息", async () => {
  const broken = {
    select: () => ({ from: () => ({ where: () => Promise.reject(new Error("private-value")) }) }),
  };
  await expect(checkMatchDatabase(broken as unknown as Db)).rejects.toThrow(
    /^无法核对找人数据库权限，请检查连接与角色配置$/,
  );
});
