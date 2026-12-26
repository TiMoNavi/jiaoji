import assert from "node:assert/strict";
import { test } from "node:test";
import { legacyPlan, loadMigrationUnits, upgradeEnrollment } from "./enrollment-upgrade.mjs";
import { isolatedDatabase, rehearseInMemory } from "./enrollment-upgrade-pglite.mjs";
import {
  assertEmptyDatabase,
  localTargets,
  prepareEmptyTargets,
} from "./enrollment-upgrade-targets.mjs";

const root = "postgres://127.0.0.1:15432/sample_e2e";

test("只允许本机专用库，分库须属于同一次联调", () => {
  assert.deepEqual(
    localTargets([root, root + "_event", root + "_roster"]).map(({ name }) => name),
    ["sample_e2e", "sample_e2e_event", "sample_e2e_roster"],
  );
  for (const host of ["localhost", "[::1]"]) {
    assert.equal(localTargets([root.replace("127.0.0.1", host)]).length, 1);
  }
  assert.throws(() => localTargets([root, root]), /分库/);
  assert.throws(() => localTargets([root, root.replace("15432", "15433") + "_event"]), /分库/);
  assert.throws(() => localTargets([root, root.replace("sample", "unrelated")]), /分库/);
});

test("地址异常、远程目标或附加参数在连接前就被拒绝", async () => {
  let calls = 0;
  for (const url of [
    "无效地址",
    root.replace("postgres:", "https:"),
    root.replace("127.0.0.1", "db.example.org"),
    root.replace("sample_e2e", "production"),
    root + "?host=db.example.org",
    root + "#extra",
    root + "/other",
    root + "_".repeat(64),
  ]) {
    await assert.rejects(
      upgradeEnrollment({
        urls: [url],
        eventUrl: url,
        rosterUrl: url,
        connect() {
          calls += 1;
        },
      }),
      /联调/,
    );
  }
  assert.equal(calls, 0);
});

test("缺少指定迁移时，阻止错误地把新库当成旧库", () => {
  assert.throws(() => legacyPlan([]), /缺少迁移/);
});

test("空库允许预装项目扩展，已有空表和连接错库必须拒绝", () =>
  isolatedDatabase(async ({ db, pg, name }) => {
    await pg.exec("CREATE EXTENSION citext; CREATE EXTENSION vector;");
    await assertEmptyDatabase(db, name);
    await assert.rejects(assertEmptyDatabase(db, "other_e2e"), /实际连接/);
    await pg.exec("CREATE TABLE public.kept(value text)");
    await assert.rejects(assertEmptyDatabase(db, name), /新空库/);
    const { rows } = await pg.query("SELECT * FROM public.kept");
    assert.deepEqual(rows, []);
  }));

test("已有业务 schema 即便没有数据行也不能作为升级起点", () =>
  isolatedDatabase(async ({ db, pg, name }) => {
    await pg.exec("CREATE SCHEMA existing");
    await assert.rejects(assertEmptyDatabase(db, name), /新空库/);
  }));

test("没有建表和准备角色权限时，在安装迁移前停止", () =>
  isolatedDatabase(async ({ db, pg, name }) => {
    await pg.exec("CREATE ROLE limited_e2e; SET ROLE limited_e2e;");
    await assert.rejects(assertEmptyDatabase(db, name), /权限/);
  }));

test("若已有分库非空，在创建其余分库之前停止", () =>
  isolatedDatabase(async (primary) =>
    isolatedDatabase(async (existing) => {
      await existing.pg.exec("CREATE TABLE public.kept(value text)");
      // PGlite 的独立实例使用同名缺省库，这里依靠不同地址选择实例。
      const targets = [
        { url: root, name: primary.name },
        { url: root + "_new", name: "missing_e2e" },
        { url: root + "_existing", name: existing.name },
      ];
      function database(url) {
        if (url === root) return primary.db;
        assert.equal(url, root + "_existing");
        return existing.db;
      }
      await assert.rejects(prepareEmptyTargets(targets, database), /新空库/);
      const { rows } = await primary.pg.query(
        "SELECT 1 FROM pg_database WHERE datname = 'missing_e2e'",
      );
      assert.deepEqual(rows, []);
    }),
  ));

for (const split of [false, true]) {
  test("PGlite 升级复验 " + (split ? "分库" : "单库"), async () => {
    await rehearseInMemory(await loadMigrationUnits(), split);
  });
}
