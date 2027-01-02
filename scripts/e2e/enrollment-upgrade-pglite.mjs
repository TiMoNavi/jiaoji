/** 只在本进程创建 PGlite 实例，不经过联调配置、网络或外部数据库。 */
import { createRequire } from "node:module";
import { legacyPlan, rehearseEnrollment } from "./enrollment-upgrade.mjs";
import { assertEmptyDatabase } from "./enrollment-upgrade-targets.mjs";

const dbRequire = createRequire(new URL("../../packages/db/package.json", import.meta.url));
const { PGlite } = dbRequire("@electric-sql/pglite");
const { citext } = dbRequire("@electric-sql/pglite/contrib/citext");
const { vector } = dbRequire("@electric-sql/pglite/vector");
const { drizzle } = dbRequire("drizzle-orm/pglite");
const { migrate } = dbRequire("drizzle-orm/pglite/migrator");

export async function isolatedDatabase(work) {
  const pg = new PGlite({ extensions: { citext, vector } });
  try {
    const { rows } = await pg.query("SELECT current_database() AS name");
    const db = drizzle(pg);
    const name = rows[0].name;
    await assertEmptyDatabase(db, name);
    return await work({ db, pg, name });
  } finally {
    await pg.close();
  }
}

export async function rehearseInMemory(units, split) {
  const plan = legacyPlan(units);
  return isolatedDatabase(async ({ db: event }) => {
    async function check({ db: roster }) {
      const targets = new Set([event, roster]);
      await rehearseEnrollment({
        event,
        roster,
        plan,
        async migrate() {
          for (const db of targets) {
            for (const unit of units) await migrate(db, unit);
          }
        },
      });
    }
    if (split) return isolatedDatabase(check);
    return check({ db: event });
  });
}
