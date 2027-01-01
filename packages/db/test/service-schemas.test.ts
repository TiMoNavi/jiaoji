/** 分 schema 的迁移（0013）在已有数据的库上执行：数据原样搬过去，账号权限照样生效。 */
import { PGlite } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { vector } from "@electric-sql/pglite/vector";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONTACT_ROLE, loginStatements, roleStatements, SERVICE_ROLES } from "../src/roles";
import { migrationUnits } from "../src/migrations";

const [history, ...services] = migrationUnits().map((unit) => unit.migrationsFolder);

function tagsOf(folder: string) {
  const journal = JSON.parse(readFileSync(join(folder, "meta/_journal.json"), "utf8")) as {
    entries: { tag: string }[];
  };
  return journal.entries.map((entry) => entry.tag);
}

async function apply(pg: PGlite, tag: string, folder = history!) {
  const file = readFileSync(join(folder, `${tag}.sql`), "utf8");
  for (const statement of file.split("--> statement-breakpoint")) await pg.exec(statement);
}

async function seedCodes(pg: PGlite) {
  await pg.exec(`
    INSERT INTO contact.contact_qr_codes (user_id, wechat, social) VALUES
      ('00000000-0000-4000-8000-000000000002', decode('ff0031','hex'), NULL),
      ('00000000-0000-4000-8000-000000000003', NULL, decode('02c1fe','hex')),
      ('00000000-0000-4000-8000-000000000004', NULL, NULL);
  `);
}

async function checkCodes(pg: PGlite) {
  const codes = await pg.query(`
    SELECT right(user_id::text, 1) AS owner, kind, encode(bytes, 'hex') AS content, audience, encrypted
    FROM contact.contact_qr_codes ORDER BY user_id, kind
  `);
  const legacy = { audience: null, encrypted: false };
  expect(codes.rows).toEqual([
    { owner: "1", kind: "social", content: "03ff00", ...legacy },
    { owner: "1", kind: "wechat", content: "0002ff", ...legacy },
    { owner: "2", kind: "wechat", content: "ff0031", ...legacy },
    { owner: "3", kind: "social", content: "02c1fe", ...legacy },
  ]);
  await expect(
    pg.exec(`INSERT INTO contact.contact_qr_codes (user_id, kind, bytes, encrypted)
             SELECT user_id, kind, bytes, encrypted FROM contact.contact_qr_codes LIMIT 1`),
  ).rejects.toThrow(/contact_qr_user_kind/);
  await expect(
    pg.exec("UPDATE contact.contact_qr_codes SET audience = 'connected'"),
  ).rejects.toThrow(/contact_qr_legacy/);
  await expect(
    pg.exec("UPDATE contact.contact_qr_codes SET encrypted = true, audience = 'public'"),
  ).rejects.toThrow(/contact_qr_audience/);
}

async function migrateLegacyDatabase(pg: PGlite) {
  const tags = tagsOf(history!);
  const at = tags.indexOf("0013_service_schemas");
  for (const tag of tags.slice(0, at)) await apply(pg, tag);

  const user = "00000000-0000-4000-8000-000000000001";
  await pg.exec(`
    INSERT INTO users (id, display_name) VALUES ('${user}', '甲');
    INSERT INTO contact_channels (user_id, kind, audience) VALUES ('${user}', 'wechat_id', 'public');
    INSERT INTO contact_qr_codes (user_id, wechat, social)
      VALUES ('${user}', decode('0002ff','hex'), decode('03ff00','hex'));
    INSERT INTO outbox (topic, key, payload) VALUES ('account.deletion_requested', '${user}', '{}');
  `);
  await apply(pg, "0013_service_schemas");
  await seedCodes(pg);
  for (const tag of tags.slice(at + 1)) await apply(pg, tag);
  // 之后各服务自己的迁移：后来新增的服务在这里建自己的 schema，建完才能授权
  for (const folder of services) {
    for (const tag of tagsOf(folder)) await apply(pg, tag, folder);
  }
}

async function checkGrantsAfterRoleScriptRerun(pg: PGlite) {
  for (const statement of roleStatements) await pg.exec(statement);
  await pg.exec("GRANT jiaoji_onboarding TO jiaoji_identity");
  // 旧版名单角色还不能投递事件。
  await pg.exec("REVOKE INSERT ON shared.outbox FROM jiaoji_roster");
  await pg.exec("REVOKE USAGE, SELECT ON ALL SEQUENCES IN SCHEMA shared FROM jiaoji_roster");
  for (const statement of roleStatements) await pg.exec(statement);
  const privileges = await pg.query(
    "SELECT has_schema_privilege('jiaoji_identity','onboarding','USAGE') AS single,has_schema_privilege('jiaoji_identity_host','onboarding','USAGE') AS grouped",
  );
  expect(privileges.rows).toEqual([{ single: false, grouped: true }]);
}

async function checkRosterPublisher(pg: PGlite) {
  await pg.exec("SET ROLE jiaoji_roster");
  const eventId = "00000000-0000-4000-8000-000000000004";
  await pg.query(
    "INSERT INTO shared.outbox (topic, key, payload) VALUES ('event.roster.changed', $1, $2)",
    [eventId, { event_id: eventId }],
  );
  const privileges = await pg.query(
    "SELECT has_table_privilege('shared.outbox', 'SELECT, UPDATE, DELETE') AS allowed",
  );
  expect(privileges.rows).toEqual([{ allowed: false }]);
  for (const { schema } of SERVICE_ROLES) {
    const access = await pg.query("SELECT has_schema_privilege($1::name, 'USAGE') AS allowed", [
      schema,
    ]);
    expect(access.rows, schema).toEqual([{ allowed: schema === "roster" }]);
  }
}

describe("分 schema 迁移", () => {
  it("旧库里的数据搬到各自的 schema，受限账号只碰得到自己的", async () => {
    const pg = new PGlite({ extensions: { vector, citext } });
    await migrateLegacyDatabase(pg);

    const moved = await pg.query<{ users: number; channels: number; events: number }>(`
      SELECT (SELECT count(*) FROM identity.users)::int AS users,
        (SELECT count(*) FROM contact.contact_channels)::int AS channels,
        (SELECT count(*) FROM shared.outbox)::int AS events`);
    expect(moved.rows[0]).toEqual({ users: 1, channels: 1, events: 1 });
    // 发件箱的自增序列跟着表走
    await pg.exec(`INSERT INTO shared.outbox (topic, key, payload) VALUES ('x', 'y', '{}')`);

    await checkGrantsAfterRoleScriptRerun(pg);
    await checkRosterPublisher(pg);
    await pg.exec(`SET ROLE ${CONTACT_ROLE}`);
    await pg.query("SELECT * FROM contact.contact_channels");
    await checkCodes(pg);
    await expect(pg.query("SELECT * FROM identity.users")).rejects.toThrow(/permission denied/);
    await pg.close();
  }, 60_000);

  it("按环境变量建登录账号，拒绝会破坏 SQL 的密码", () => {
    expect(loginStatements({})).toEqual([]);
    expect(loginStatements({ DB_PASSWORD_EVENT: "b".repeat(16) }).at(-1)).toBe(
      "GRANT jiaoji_event_host TO jiaoji_event_app",
    );
    expect(loginStatements({ DB_PASSWORD_CONTACT: "a".repeat(16) }).at(-1)).toBe(
      "GRANT jiaoji_contact TO jiaoji_contact_app",
    );
    expect(() => loginStatements({ DB_PASSWORD_EVENT: "x'; DROP ROLE jiaoji; --" })).toThrow();
  });
});
