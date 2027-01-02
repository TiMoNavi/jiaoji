import type { Db } from "@jiaoji/db";
import { sql } from "drizzle-orm";

function forbidden(name: string) {
  return (
    [
      "CONTACT_ENCRYPTION_KEY",
      "MATERIAL_REDACTION_KEY",
      "POSTGRES_PASSWORD",
      "E2E_DATABASE_URL",
    ].includes(name) ||
    name.startsWith("DB_PASSWORD_") ||
    (name.startsWith("SERVICE_TOKEN_") && name !== "SERVICE_TOKEN_MATCH") ||
    /^APP_.+_DATABASE_URL$/.test(name)
  );
}

export function checkMatchEnvironment(env: NodeJS.ProcessEnv) {
  if (Object.keys(env).some((name) => forbidden(name.toUpperCase()) && env[name] !== undefined))
    throw new Error("找人进程收到不应持有的密钥或数据库凭据，请检查服务环境变量");
}

// 同时核对实际登录者和当前角色。单独 SET ROLE 不会收回原登录者的权限。
const isolated = sql<boolean>`(
  WITH reachable AS (
    SELECT r.oid, r.rolsuper, r.rolcreaterole, r.rolbypassrls, r.rolreplication
    FROM pg_catalog.pg_roles r
    WHERE r.rolname IN (session_user, current_user)
       OR pg_catalog.pg_has_role(session_user, r.oid, 'MEMBER')
       OR pg_catalog.pg_has_role(current_user, r.oid, 'MEMBER')
  ), restricted AS (
    SELECT oid FROM pg_catalog.pg_namespace WHERE nspname IN ('contact', 'material')
  )
  SELECT NOT EXISTS (
    SELECT FROM reachable WHERE rolsuper OR rolcreaterole OR rolbypassrls OR rolreplication
  ) AND NOT EXISTS (
    SELECT FROM reachable r, restricted n
    WHERE pg_catalog.has_schema_privilege(r.oid, n.oid, 'USAGE')
  ) AND NOT EXISTS (
    SELECT FROM reachable r, pg_catalog.pg_class c
    WHERE c.relnamespace IN (SELECT oid FROM restricted)
      AND c.relkind IN ('r', 'v', 'm', 'p', 'f')
      AND (pg_catalog.has_table_privilege(r.oid, c.oid, 'SELECT')
        OR pg_catalog.has_any_column_privilege(r.oid, c.oid, 'SELECT'))
  )
)`;

export async function checkMatchDatabase(db: Db) {
  const [access] = await db
    .select({ isolated })
    .from(sql`pg_catalog.pg_namespace`)
    .where(sql`nspname = 'match' AND pg_catalog.has_schema_privilege(current_user, oid, 'USAGE')`)
    .catch(() => {
      throw new Error("无法核对找人数据库权限，请检查连接与角色配置");
    });
  if (access?.isolated !== true)
    throw new Error("找人数据库权限配置不正确，请使用仅有找人权限的数据库账号");
}
