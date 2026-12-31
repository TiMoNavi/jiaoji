import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { loadMigrationUnits } from "../enrollment-upgrade.mjs";
import { isolatedDatabase } from "../enrollment-upgrade-pglite.mjs";
import { assertEmptyDatabase } from "../enrollment-upgrade-targets.mjs";
import { seedBeforeMerge, verifyRecovery } from "./upgrade-data.mjs";
import { installThrough, upgradePlan, verifyJournals } from "./upgrade-migrations.mjs";
import {
  compareAdmissionHistory,
  compareDecisions,
  compareExisting,
  compareExtension,
  compareQueue,
  compareTables,
  snapshot,
} from "./upgrade-snapshot.mjs";
import { seedAdmissionHistory, seedQueue, seedTemplates } from "./upgrade-queue.mjs";
import { rehearseServiceUpgrade, verifyServiceUpgrade } from "./upgrade.mjs";

const dbRequire = createRequire(new URL("../../../packages/db/package.json", import.meta.url));
const { tsImport } = dbRequire("tsx/esm/api");
const { migrate } = dbRequire("drizzle-orm/pglite/migrator");
const local = "postgres://127.0.0.1:15432/merge_e2e";

test("非本机、非专用库和附加参数都在尝试连接前被拒绝，连接错误不带原文", async () => {
  let calls = 0;
  const connect = () => {
    calls += 1;
    throw new Error("do-not-print");
  };
  for (const url of [
    local.replace("127.0.0.1", "demo.invalid"),
    local.replace(":15432", ""),
    local.replace("merge_e2e", "existing"),
    local + "?host=demo.invalid",
  ])
    await assert.rejects(verifyServiceUpgrade({ url, connect }), /升级联调/);
  assert.equal(calls, 0);
  await assert.rejects(
    verifyServiceUpgrade({ url: local, connect }),
    /^Error: 检查独占的本机新空库失败$/,
  );
  assert.equal(calls, 1);
});

async function exercise({ db, pg }) {
  const units = await loadMigrationUnits();
  const { roleStatements } = await tsImport("../../../packages/db/src/roles.ts", import.meta.url);
  let migrations = 0;
  let rounds = 0;
  const result = await rehearseServiceUpgrade({
    db,
    async migrate() {
      migrations += 1;
      for (const unit of units) await migrate(db, unit);
    },
    async roles() {
      for (const statement of roleStatements) await pg.exec(statement);
      rounds += 1;
    },
  });
  assert.equal(migrations, 2);
  assert.equal(rounds, 2);
  assert.equal(result.legacy, 68);
  assert.equal(result.merged, 70);
  assert.equal(result.extended, 74);
  assert.equal(result.queued, 76);
  assert.equal(result.revised, 77);
  assert.equal(result.admissions, 78);
  assert.ok(result.latest >= result.admissions);
  verifyTableCounts(result);
}

function verifyTableCounts(result) {
  const retained = result.tables.filter(({ after }) => after !== null);
  assert.equal(result.tables.length, 72);
  assert.equal(retained.length, 69);
  assert.ok(result.tables.every(({ before }) => before > 0));
  assert.equal(
    result.tables.reduce((sum, table) => sum + table.before, 0),
    85,
  );
  assert.equal(
    retained.reduce((sum, table) => sum + table.after, 0),
    80,
  );
  assert.equal(
    retained.reduce((sum, table) => sum + table.columns, 0),
    508,
  );
  assert.deepEqual(
    result.extensionTables,
    retained.map(({ name, after, columns }) => ({
      name,
      before: after,
      after,
      columns: columns + Number(name === "roster.entries"),
    })),
  );
  verifyQueueCounts(result);
}

function verifyQueueCounts(result) {
  for (const [tables, expectedRows, expectedColumns] of [
    [result.queueTables, 98, 518],
    [result.decisionTables, 103, 523],
    [result.admissionTables, 111, 524],
  ]) {
    assert.equal(tables.length, 70);
    assert.equal(
      tables.reduce((sum, row) => sum + row.after, 0),
      expectedRows,
    );
    assert.equal(
      tables.reduce((sum, row) => sum + row.columns, 0),
      expectedColumns,
    );
  }
}

test("PGlite 从合并前逐表升级，重跑迁移与角色授权，再反查错误的迁移时间、摘要和跨行标记", () =>
  isolatedDatabase(async ({ db, pg, name }) => {
    await exercise({ db, pg });
    await assert.rejects(assertEmptyDatabase(db, name), /新空库/);
    for (const change of [{ hash: "wrong" }, { folderMillis: 1 }]) {
      const plan = await upgradePlan();
      Object.assign(plan[0].migrations[0], change);
      await assert.rejects(verifyJournals(db, plan, "latest"), /迁移顺序、时间或摘要不一致/);
    }
    await pg.exec(
      "UPDATE roster.entries SET legacy_admission_user_id = gen_random_uuid() WHERE student_id='D3'",
    );
    await assert.rejects(verifyRecovery(db), /原申请人/);
  }));

test("空表和重复行都核对，顺序可变，精度、空值、字节或行数有变化必须拦住且不输出行内容", () =>
  isolatedDatabase(async ({ db, pg }) => {
    await pg.exec("CREATE TABLE public.demo(n bigint, t timestamptz, v text, b bytea)");
    const empty = await snapshot(db);
    assert.deepEqual(compareTables(empty, await snapshot(db)), [
      { name: "public.demo", before: 0, after: 0, columns: 4 },
    ]);
    await pg.exec(`INSERT INTO demo VALUES
      (9007199254740992,'2037-01-01 00:00:00.123456+00',NULL,decode('0001','hex')),
      (0,NULL,'do-not-print',NULL), (0,NULL,'do-not-print',NULL)`);
    const original = await snapshot(db);
    assert.throws(() => compareTables(empty, original), /行数变化/);
    const reversed = await snapshot(db);
    reversed.get("public.demo").records.reverse();
    compareTables(original, reversed);
    for (const assignment of [
      "n=n+1",
      "t=t+interval '1 microsecond'",
      "v='NULL'",
      "b=decode('0002','hex')",
    ]) {
      await pg.exec("BEGIN");
      await pg.exec("UPDATE demo SET " + assignment + " WHERE n>0");
      const changed = await snapshot(db);
      assert.throws(
        () => compareTables(original, changed),
        (error) => error.message === "持久列内容变化 public.demo",
      );
      await pg.exec("ROLLBACK");
    }
    await pg.exec("ALTER TABLE demo DROP COLUMN b");
    const dropped = await snapshot(db);
    assert.throws(() => compareTables(original, dropped), /持久列结构变化/);
  }));

const extensionErrors = [
  ["UPDATE event.event_posts SET body='do-not-print'", "持久列内容变化 event.event_posts"],
  ["UPDATE activity.feedback_totals SET again=2", "持久列内容变化 activity.feedback_totals"],
  ["UPDATE roster.entries SET legacy_admission_user_id=NULL", "持久列内容变化 roster.entries"],
  ["ALTER TABLE event.event_posts ALTER body DROP NOT NULL", "持久列结构变化 event.event_posts"],
  ["ALTER TABLE identity.users ADD COLUMN extra text", "持久列结构变化 identity.users"],
  ["CREATE TABLE public.extra(n integer)", "核对中意外增加表 public.extra"],
  [
    "ALTER TABLE event.events DROP COLUMN retired_widget_ids",
    "扩展列结构不符 event.events.retired_widget_ids",
  ],
  [
    "ALTER TABLE event.event_posts ALTER instance_id DROP NOT NULL",
    "扩展列结构不符 event.event_posts.instance_id",
  ],
  [
    "UPDATE event.events SET retired_widget_ids=ARRAY[gen_random_uuid()] WHERE join_policy='approval'",
    "扩展列回填不符 event.events.retired_widget_ids",
  ],
  [
    "ALTER TABLE activity.draft_budgets DROP COLUMN kind",
    "新增起草预算表结构不符 activity.draft_budgets",
  ],
  [
    "INSERT INTO activity.draft_budgets VALUES (gen_random_uuid(),'do-not-print',1)",
    "新增起草预算表不为空 activity.draft_budgets",
  ],
  ...[
    "event.event_posts",
    "event.event_post_images",
    "event.event_post_reports",
    "activity.activity_feedback",
    "activity.feedback_totals",
  ].map((name) => [
    `UPDATE ${name} SET instance_id=gen_random_uuid()`,
    "扩展列回填不符 " + name + ".instance_id",
  ]),
];

test("扩展迁移拒绝旧数据变化、意外增表增列、错误回填或非空预算表，报错不带行内容", () =>
  isolatedDatabase(async ({ db, pg }) => {
    const plan = await upgradePlan();
    await installThrough(db, plan, "legacy");
    await seedBeforeMerge(db);
    await installThrough(db, plan, "merged");
    const merged = await snapshot(db);
    await installThrough(db, plan, "extended");
    compareExtension(merged, await snapshot(db));
    for (const [change, reason] of extensionErrors) {
      await pg.exec("BEGIN");
      await pg.exec(change);
      const changed = await snapshot(db);
      assert.throws(
        () => compareExtension(merged, changed),
        (error) => error.message === reason,
      );
      await pg.exec("ROLLBACK");
    }
  }));

test("模拟再加一条改列迁移，仍核对第 74、76、77、78 条边界，再执行两轮最新版迁移和授权", () =>
  isolatedDatabase(async ({ db }) => {
    const plan = await upgradePlan();
    const event = plan.find(({ unit }) => unit.name === "event");
    event.migrations.push({
      sql: ["ALTER TABLE event.events ADD COLUMN upgrade_fixture text"],
      folderMillis: event.migrations.at(-1).folderMillis + 1,
      hash: "fixture",
    });
    event.latest += 1;
    const calls = [];
    const result = await rehearseServiceUpgrade({
      db,
      plan,
      async migrate() {
        if (!calls.length) await verifyJournals(db, plan, "admissions");
        for (const { unit, migrations } of plan)
          await db.dialect.migrate(migrations, db.session, unit);
        calls.push("migrate");
      },
      roles: () => calls.push("roles"),
    });
    assert.deepEqual(calls, ["migrate", "roles", "migrate", "roles"]);
    assert.equal(result.extended, 74);
    assert.equal(result.queued, 76);
    assert.equal(result.revised, 77);
    assert.equal(result.admissions, 78);
    assert.ok(result.latest > result.admissions);
    verifyTableCounts(result);
  }));

async function rejectChanges({ db, pg }, before, check, errors) {
  for (const [statement, reason] of errors) {
    await pg.exec("BEGIN");
    try {
      await pg.exec(statement);
      const changed = await snapshot(db);
      assert.throws(
        () => check(before, changed),
        (error) => error.message === reason,
      );
    } finally {
      await pg.exec("ROLLBACK");
    }
  }
}

const queueErrors = [
  ["UPDATE event.events SET cancellation_reason='do-not-print'", "新增列回填不符 event.events"],
  ["UPDATE event.events SET change_revision=1", "新增列回填不符 event.events"],
  ["UPDATE signup.event_members SET waitlisted_at=now()", "新增列回填不符 signup.event_members"],
  ["UPDATE event.events SET template_id=NULL", "持久列内容变化 event.events"],
  ["ALTER TABLE event.events DROP COLUMN cancelled_at", "新增列结构不符 event.events"],
];

test("旧活动、排队时间、撤销决定、审批边界及旧通知必须逐行核对", () =>
  isolatedDatabase(async (memory) => {
    const { db } = memory;
    const plan = await upgradePlan();
    await installThrough(db, plan, "legacy");
    await installThrough(db, plan, "merged");
    await installThrough(db, plan, "extended");
    await seedTemplates(db);
    const before = await snapshot(db);
    await installThrough(db, plan, "queued");
    compareQueue(before, await snapshot(db));
    await rejectChanges(memory, before, compareQueue, queueErrors);
    await seedQueue(db);
    const queued = await snapshot(db);
    await installThrough(db, plan, "revised");
    const revised = await snapshot(db);
    compareDecisions(queued, revised);
    await rejectChanges(memory, revised, compareExisting, [
      [
        "UPDATE signup.event_members SET first_decision_version=NULL",
        "持久列内容变化 signup.event_members",
      ],
    ]);
    await rejectChanges(memory, queued, compareDecisions, [
      [
        "UPDATE signup.event_members SET first_decision_version=3 WHERE state='pending'",
        "新增列回填不符 signup.event_members",
      ],
      [
        "UPDATE signup.event_members SET first_decision_version=1 WHERE state='active'",
        "新增列回填不符 signup.event_members",
      ],
      [
        "UPDATE signup.event_members SET pending_decision=NULL",
        "持久列内容变化 signup.event_members",
      ],
      ["UPDATE notify.notifications SET read_at=now()", "持久列内容变化 notify.notifications"],
      ["UPDATE notify.delivery_queue SET version=4", "持久列内容变化 notify.delivery_queue"],
    ]);
  }));

const admissionErrors = [
  ...["active", "pending", "waitlisted", "left", "removed"].flatMap((state) =>
    ["NULL", "NOT NULL"].map((date) => [
      `UPDATE signup.event_members SET has_joined=NOT has_joined WHERE state='${state}' AND joined_at IS ${date}`,
      "新增列回填不符 signup.event_members",
    ]),
  ),
  [
    "ALTER TABLE signup.event_members ALTER has_joined DROP NOT NULL",
    "新增列结构不符 signup.event_members",
  ],
  [
    "UPDATE signup.event_members SET joined_at=created_at WHERE state='active' AND joined_at IS NULL",
    "持久列内容变化 signup.event_members",
  ],
  [
    "UPDATE signup.event_members SET waitlisted_at=NULL WHERE joined_at IS NOT NULL",
    "持久列内容变化 signup.event_members",
  ],
  [
    "UPDATE signup.event_members SET joined_at=joined_at+interval '1 microsecond' WHERE state='left'",
    "持久列内容变化 signup.event_members",
  ],
];

test("第 78 条按场次保留五种状态的入场事实和旧日期，无日期不能补造，后续升级不能覆盖标记", () =>
  isolatedDatabase(async (memory) => {
    const { db, pg } = memory;
    const plan = await upgradePlan();
    for (const stage of ["legacy", "merged", "extended"]) await installThrough(db, plan, stage);
    await seedTemplates(db);
    await installThrough(db, plan, "queued");
    await seedQueue(db);
    await installThrough(db, plan, "revised");
    await seedAdmissionHistory(db);
    const before = await snapshot(db);
    await installThrough(db, plan, "admissions");
    const admissions = await snapshot(db);
    compareAdmissionHistory(before, admissions);
    await rejectChanges(memory, before, compareAdmissionHistory, admissionErrors);
    await rejectChanges(memory, admissions, compareExisting, [
      ["UPDATE signup.event_members SET has_joined=false", "持久列内容变化 signup.event_members"],
    ]);
    const { rows } = await pg.query(`INSERT INTO signup.event_members(event_id,user_id,state)
      SELECT event_id, gen_random_uuid(), 'pending' FROM signup.event_members LIMIT 1
      RETURNING has_joined`);
    assert.equal(rows[0].has_joined, false);
  }));
