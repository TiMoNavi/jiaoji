/** 权限联调只核对本轮登录和权限元数据，不取用户数据、库名或账号名作报告。 */
import { createRequire } from "node:module";
import { localTargets } from "../enrollment-upgrade-targets.mjs";

const postgres = createRequire(new URL("../../../packages/db/package.json", import.meta.url))(
  "postgres",
);

export async function verifyRestrictedLogin(sql, { username, role }, database) {
  const [row] = await sql`
    SELECT current_database() = ${database} AND session_user = ${username}
      AND current_user = session_user
      AND pg_has_role(session_user, ${role}::name, 'USAGE')
      AND has_schema_privilege('match', 'USAGE')
      AND has_table_privilege('match.needs', 'SELECT')
      AND NOT EXISTS (
        SELECT FROM pg_catalog.pg_roles
        WHERE (rolname = session_user OR pg_has_role(session_user, oid, 'MEMBER'))
          AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls
            OR rolname NOT IN (session_user, ${role}::name))
      ) AS restricted`;
  return row?.restricted === true;
}

export async function verifyProtectedSchemas(sql, username) {
  const [row] = await sql`
    WITH protected AS (
      SELECT oid, nspname FROM pg_catalog.pg_namespace WHERE nspname IN ('contact', 'material')
    ), relations AS (
      SELECT c.oid, n.nspname, c.relname
      FROM pg_catalog.pg_class c JOIN protected n ON c.relnamespace = n.oid
      WHERE c.relkind IN ('r', 'v', 'm', 'p', 'f')
    ), fields AS (
      SELECT c.nspname, c.relname, a.attname
      FROM relations c JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
      WHERE a.attnum > 0 AND NOT a.attisdropped
    )
    SELECT (SELECT count(*) = 2 AND bool_and(NOT has_schema_privilege(
      ${username}::name, oid, 'USAGE,CREATE')) FROM protected) AS schemas,
      (SELECT bool_and(NOT has_table_privilege(${username}::name, oid, 'SELECT')
        AND NOT has_any_column_privilege(${username}::name, oid, 'SELECT'))
        FROM relations) AS denied,
      (SELECT count(*) = 8 FROM fields WHERE (nspname, relname, attname) IN (
        ('contact', 'contact_channels', 'value_ciphertext'),
        ('contact', 'contact_qr_codes', 'bytes'),
        ('contact', 'contact_grants', 'status'),
        ('contact', 'contact_grants', 'message'),
        ('contact', 'contact_access_log', 'channel_id'),
        ('material', 'materials', 'storage_key'),
        ('material', 'material_chunks', 'text'),
        ('material', 'material_redactions', 'value_ciphertext')
      )) AS present`;
  return row?.schemas === true && row.denied === true && row.present === true;
}

// 在另建核验连接之前，确认找人服务本身已用预期的受限账号连到本轮库。
async function runningSession(sql, username, database) {
  const [row] = await sql`
    SELECT current_database() = ${database} AND EXISTS (
      SELECT FROM pg_catalog.pg_stat_activity
      WHERE datname = current_database() AND usename = ${username} AND pid <> pg_backend_pid()
    ) AS connected`;
  return row?.connected === true;
}

export async function verifyDatabase(sqlOf, login) {
  const [{ name }] = localTargets([login.url]);
  const primary = sqlOf("match");
  if (!(await runningSession(primary, login.username, name))) return false;
  const sql = postgres(login.url, {
    max: 1,
    connect_timeout: 5,
    connection: { statement_timeout: 5000 },
    onnotice: () => {},
  });
  try {
    if (!(await verifyRestrictedLogin(sql, login, name))) return false;
    if (!(await verifyProtectedSchemas(sql, login.username))) return false;
    // 分库时还需在数据实际所在库上，按找人登录身份重算权限。
    const owners = new Set([sqlOf("contact"), sqlOf("material")]);
    owners.delete(primary);
    for (const owner of owners) {
      if (!(await verifyProtectedSchemas(owner, login.username))) return false;
    }
    return true;
  } finally {
    await sql.end({ timeout: 5 });
  }
}
