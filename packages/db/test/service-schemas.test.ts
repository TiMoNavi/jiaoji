/** 分 schema 的迁移（0013）在已有数据的库上执行：数据原样搬过去，账号权限照样生效。 */
import { PGlite } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { vector } from "@electric-sql/pglite/vector";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONTACT_ROLE, CORE_ROLE, loginStatements, roleStatements } from "../src/roles";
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

describe("分 schema 迁移", () => {
  it("旧库里的数据搬到各自的 schema，受限账号只碰得到自己的", async () => {
    const pg = new PGlite({ extensions: { vector, citext } });
    const tags = tagsOf(history!);
    const at = tags.indexOf("0013_service_schemas");
    for (const tag of tags.slice(0, at)) await apply(pg, tag);

    const user = "00000000-0000-4000-8000-000000000001";
    await pg.exec(`
      INSERT INTO users (id, display_name) VALUES ('${user}', '甲');
      INSERT INTO contact_channels (user_id, kind, audience) VALUES ('${user}', 'wechat_id', 'public');
      INSERT INTO outbox (topic, key, payload) VALUES ('account.deletion_requested', '${user}', '{}');
    `);
    await apply(pg, "0013_service_schemas");
    for (const tag of tags.slice(at + 1)) await apply(pg, tag);
    // 之后各服务自己的迁移：后来新增的服务在这里建自己的 schema，建完才能授权
    for (const folder of services) {
      for (const tag of tagsOf(folder)) await apply(pg, tag, folder);
    }

    const moved = await pg.query<{ users: number; channels: number; events: number }>(`
      SELECT (SELECT count(*) FROM identity.users)::int AS users,
        (SELECT count(*) FROM contact.contact_channels)::int AS channels,
        (SELECT count(*) FROM shared.outbox)::int AS events`);
    expect(moved.rows[0]).toEqual({ users: 1, channels: 1, events: 1 });
    // 发件箱的自增序列跟着表走
    await pg.exec(`INSERT INTO shared.outbox (topic, key, payload) VALUES ('x', 'y', '{}')`);

    // 角色脚本可以重复跑
    for (const statement of [...roleStatements, ...roleStatements]) await pg.exec(statement);
    await pg.exec(`SET ROLE ${CONTACT_ROLE}`);
    await pg.query("SELECT * FROM contact.contact_channels");
    await expect(pg.query("SELECT * FROM identity.users")).rejects.toThrow(/permission denied/);
    await pg.exec(`SET ROLE ${CORE_ROLE}`);
    for (const table of ["identity.users", "contact.contact_channels", "shared.outbox"]) {
      await expect(pg.query(`SELECT * FROM ${table}`)).rejects.toThrow(/permission denied/);
    }
    await pg.close();
  }, 60_000);

  it("按环境变量建登录账号，拒绝会破坏 SQL 的密码", () => {
    expect(loginStatements({})).toEqual([]);
    expect(loginStatements({ DB_PASSWORD_CONTACT: "a".repeat(16) }).at(-1)).toBe(
      "GRANT jiaoji_contact TO jiaoji_contact_app",
    );
    expect(() => loginStatements({ DB_PASSWORD_CORE: "x'; DROP ROLE jiaoji; --" })).toThrow();
  });
});
