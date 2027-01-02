import assert from "node:assert/strict";
import { rows, sql } from "../enrollment-upgrade-data.mjs";

const retiredTables = [
  "event.join_checks",
  "roster.claim_reservations",
  "roster.registration_checks",
];
const retiredColumns = ["roster_change", "roster_change_until", "latest_join"];
const marker = "legacy_admission_user_id";

// 不依赖有主键或已有数据。先查表，再查行，新增表和空表也必须出现在核对清单里。
async function catalog(db) {
  const fields = await rows(
    db,
    sql`
    SELECT n.nspname AS space, t.relname AS relation, a.attname AS field,
      pg_catalog.format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS required
    FROM pg_catalog.pg_class t
    JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
    LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE n.nspname NOT IN ('information_schema', 'drizzle') AND n.nspname !~ '^pg_'
      AND t.relkind IN ('r', 'p') AND t.relpersistence <> 't'
    ORDER BY n.nspname, t.relname, a.attnum
  `,
  );
  const tables = new Map();
  for (const { space, relation, field, type, required } of fields) {
    const key = space + "." + relation;
    if (!tables.has(key)) tables.set(key, { space, relation, columns: [] });
    if (field !== null) tables.get(key).columns.push({ field, type, required });
  }
  return tables;
}

// 每列在库内转 text，保留大整数、二进制、时间的微秒和 JSON 数字精度。
// 数组只用作无歧义的边界，SQL NULL、文本 "NULL"、空字符串各不相同。
async function readTable(db, { space, relation, columns }) {
  const table = sql`${sql.identifier(space)}.${sql.identifier(relation)}`;
  const values = columns.map(({ field }) => sql`${sql.identifier(field)}::text`);
  const records = await rows(
    db,
    sql`
    SELECT array_to_json(ARRAY[${sql.join(values, sql`, `)}]::text[])::text AS encoded FROM ${table}
  `,
  );
  return records.map(({ encoded }) => JSON.parse(encoded));
}

export async function snapshot(db) {
  const tables = await catalog(db);
  for (const table of tables.values()) table.records = await readTable(db, table);
  return tables;
}

function project(table, excluded) {
  const indexes = table.columns.flatMap(({ field }, index) =>
    excluded.includes(field) ? [] : [index],
  );
  const columns = indexes.map((index) => table.columns[index]);
  const data = table.records
    .map((row) => JSON.stringify(indexes.map((index) => row[index])))
    .sort();
  return { columns, data };
}

function compare(name, before, after, merging) {
  const old = project(before, merging && name === "event.events" ? retiredColumns : []);
  const current = project(after, merging && name === "roster.entries" ? [marker] : []);
  assert.ok(
    JSON.stringify(old.columns) === JSON.stringify(current.columns),
    "持久列结构变化 " + name,
  );
  assert.equal(current.data.length, old.data.length, "行数变化 " + name);
  assert.ok(
    old.data.every((row, index) => row === current.data[index]),
    "持久列内容变化 " + name,
  );
  return { name, before: old.data.length, after: current.data.length, columns: old.columns.length };
}

function checkRetirement(before, after) {
  for (const name of retiredTables) {
    assert.ok(
      before.get(name)?.records.length > 0 && !after.has(name),
      "旧占位表未正确退出 " + name,
    );
  }
  const present = (tables, table, field) =>
    tables.get(table)?.columns.some((c) => c.field === field);
  for (const field of retiredColumns) {
    assert.ok(
      present(before, "event.events", field) && !present(after, "event.events", field),
      "旧活动占位列未正确退出 " + field,
    );
  }
  assert.ok(!present(before, "roster.entries", marker), "名单已经有旧申请人标记，起点不正确");
  assert.ok(
    after
      .get("roster.entries")
      ?.columns.some(
        (column) => column.field === marker && column.type === "uuid" && !column.required,
      ),
    "名单缺少可空的旧申请人标记",
  );
}

export function compareTables(before, after, merging = false) {
  if (merging) checkRetirement(before, after);
  const report = [];
  for (const [name, table] of before) {
    if (merging && retiredTables.includes(name)) {
      report.push({ name, before: table.records.length, after: null, columns: 0 });
      continue;
    }
    assert.ok(after.has(name), "升级丢失表 " + name);
    report.push(compare(name, table, after.get(name), merging));
  }
  for (const name of after.keys()) assert.ok(before.has(name), "核对中意外增加表 " + name);
  return report;
}

// 固定旧版入口编号，不从被验证的迁移里取期望值。
const plaza = { field: "instance_id", type: "uuid", value: "2a29023a-c231-42d8-945e-c3d092d08a5d" };
const feedback = {
  field: "instance_id",
  type: "uuid",
  value: "2aade5bf-57e9-4a8f-9cab-f04c4fb654d6",
};
const backfills = new Map([
  ["event.event_posts", plaza],
  ["event.event_post_images", plaza],
  ["event.event_post_reports", plaza],
  ["activity.activity_feedback", feedback],
  ["activity.feedback_totals", feedback],
  ["event.events", { field: "retired_widget_ids", type: "uuid[]", value: "{}" }],
]);
const budgetTable = "activity.draft_budgets";
const budgetColumns = [
  { field: "event_id", type: "uuid", required: true },
  { field: "kind", type: "text", required: true },
  { field: "reserved_fen", type: "integer", required: true },
];

export function compareExtension(merged, extended) {
  const retained = new Map(extended);
  const budget = retained.get(budgetTable);
  assert.ok(
    !merged.has(budgetTable) && JSON.stringify(budget?.columns) === JSON.stringify(budgetColumns),
    "新增起草预算表结构不符 " + budgetTable,
  );
  assert.ok(budget.records.length === 0, "新增起草预算表不为空 " + budgetTable);
  retained.delete(budgetTable);
  // 只剔除已逐行核过的末列。其余新增、缺失和变动仍交给原比较器拦截。
  for (const [name, { field, type, value }] of backfills) {
    const table = retained.get(name);
    const column = table?.columns.at(-1);
    assert.ok(
      column?.field === field && column.type === type && column.required,
      "扩展列结构不符 " + name + "." + field,
    );
    assert.ok(
      table.records.length > 0 && table.records.every((row) => row.at(-1) === value),
      "扩展列回填不符 " + name + "." + field,
    );
    retained.set(name, {
      columns: table.columns.slice(0, -1),
      records: table.records.map((row) => row.slice(0, -1)),
    });
  }
  return compareTables(merged, retained);
}

const eventTable = "event.events";
const memberTable = "signup.event_members";
const instant = "timestamp with time zone";
const column = (field, type, required = false) => ({ field, type, required });

function stripVerified(tables, name, columns, values) {
  const table = tables.get(name);
  const offset = -columns.length;
  assert.ok(
    JSON.stringify(table?.columns.slice(offset)) === JSON.stringify(columns),
    "新增列结构不符 " + name,
  );
  const index = (field) => table.columns.findIndex((item) => item.field === field);
  const records = table.records.map((row) => {
    const expected = values((field) => row[index(field)]);
    assert.ok(
      expected.every((value, i) => row.at(offset + i) === value),
      "新增列回填不符 " + name,
    );
    return row.slice(0, offset);
  });
  tables.set(name, { columns: table.columns.slice(0, offset), records });
}

export function compareQueue(before, queued) {
  const retained = new Map(queued);
  stripVerified(
    retained,
    eventTable,
    [
      column("cancelled_at", instant),
      column("cancellation_reason", "text"),
      column("change_revision", "integer", true),
    ],
    () => [null, null, "0"],
  );
  stripVerified(
    retained,
    memberTable,
    [column("waitlisted_at", instant), column("pending_decision", "jsonb")],
    () => [null, null],
  );
  return compareTables(before, retained);
}

export function compareDecisions(before, revised) {
  const retained = new Map(revised);
  stripVerified(retained, memberTable, [column("first_decision_version", "integer")], (get) => [
    get("state") === "pending" ? String(Number(get("decision_revision")) + 1) : null,
  ]);
  return compareTables(before, retained);
}

export function compareAdmissionHistory(before, admissions) {
  const retained = new Map(admissions);
  stripVerified(retained, memberTable, [column("has_joined", "boolean", true)], (get) => [
    String(get("state") === "active" || get("joined_at") !== null),
  ]);
  return compareTables(before, retained);
}

// 后续版本允许在末尾追加列。即使尚未为它单列检查点，也要抓到第一次升级就改坏旧值的情况。
export function compareExisting(before, latest) {
  const retained = new Map(latest);
  for (const [name, previous] of before) {
    const table = latest.get(name);
    if (!table) continue;
    const count = previous.columns.length;
    retained.set(name, {
      columns: table.columns.slice(0, count),
      records: table.records.map((row) => row.slice(0, count)),
    });
  }
  return compareTables(before, retained);
}
