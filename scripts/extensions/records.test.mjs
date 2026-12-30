import assert from "node:assert/strict";
import { test } from "node:test";
import { readBlocks, validateToolSources } from "./catalog.mjs";
import { inspectBlock } from "./validate.mjs";

const field = { id: "note", type: "short", label: "说明" };
const roles = ["member", "organizer"];
const collection = { cardinality: "many", visibility: "members", fields: [field] };
const box = {
  kind: "lost_items",
  title: "遗失物品",
  label: "找物品",
  description: "登记本场遗失的物品",
  version: 1,
  order: 150,
  engine: "records",
  icon: "M5 5h14v14H5z",
  settings: [],
  actions: { submit: roles, withdraw: roles },
  access: { member: "登记物品", organizer: "查看统计" },
  provides: [],
  needs: {},
  home: { detail: "查看" },
  notifications: ["activity_update"],
  recommendation: [],
  retention: { period: "event", erasure: "remove" },
  ai: [],
  columns: ["说明"],
  pages: [],
  collection,
};

function inspect(overrides) {
  const block = { ...box, ...overrides };
  inspectBlock(block, block.kind);
  validateToolSources([block]);
}

test("新的固定字段和只读内容都可以只用一份说明", () => {
  inspect({});
  inspect({ collection: { ...collection, cardinality: "one", exportFields: ["note"] } });
  inspect({
    collection: { ...collection, cardinality: "none", fields: [] },
    actions: {},
    columns: [],
  });
  assert.throws(() => inspect({ actions: {} }));
  assert.throws(() => inspect({ actions: { ...box.actions, approve: ["organizer"] } }));
  assert.throws(() => inspect({ actions: { ...box.actions, submit: ["onsite"] } }));
  assert.throws(() => inspect({ collection: { ...collection, cardinality: "none" } }));
});

test("只允许明确声明的字段，题目和投票人不能对外公开", () => {
  for (const [fields, visibility] of [
    ["questions", "self"],
    ["options", "totals"],
  ]) {
    const form = { cardinality: "one", fields, visibility };
    inspect({ collection: form });
    assert.throws(() => inspect({ collection: { ...form, visibility: "members" } }));
    assert.throws(() => inspect({ collection: { ...form, cardinality: "many" } }));
    assert.throws(() => inspect({ collection: { ...form, exportFields: ["note"] } }));
  }
  for (const fields of [
    [field, field],
    [{ ...field, id: "constructor" }],
    [{ ...field, default: "名字" }],
    [{ ...field, type: "single", choices: ["一", "一 "] }],
    [{ ...field, type: "short", choices: [] }],
  ]) {
    assert.throws(() => inspect({ collection: { ...collection, fields } }));
  }
  assert.throws(() => inspect({ collection: { ...collection, exportFields: ["name"] } }));
  assert.throws(() => inspect({ settings: [{ key: "image", label: "图", control: "image" }] }));
});

test("新说明不能借用平台入口、其他资料、已开放工具或已有通知", () => {
  for (const kind of ["recommend", "info", "profile", "inbox"])
    assert.throws(() => inspect({ kind }), /重名/);
  assert.throws(() => inspect({ recommendation: ["needs"] }));
  assert.throws(() => inspect({ provides: ["attendees"] }));
  assert.throws(() => inspect({ notifications: ["phase"] }));
  assert.throws(() => inspect({ retention: { ...box.retention, erasure: "no_personal_data" } }));
  const original = readBlocks().find((b) => b.ai.some((f) => f.defaultEnabled));
  assert.throws(() => validateToolSources([{ ...original, kind: "new_source" }]), /默认关闭/);
  assert.throws(
    () =>
      validateToolSources([{ ...original, ai: [{ ...original.ai[0], audience: "organizer" }] }]),
    /默认关闭/,
  );
  const feature = {
    capability: "activity.lost_items",
    tool: "activity.lost_items",
    label: "进度",
    description: "物品总数",
    audience: "member",
    read: "totals",
  };
  inspect({ ai: [feature] });
  for (const read of ["self", "contacts", "published", "public"])
    assert.throws(() => inspect({ ai: [{ ...feature, read }] }));
});

test("内置来源也不能借用平台的能力或工具名", () => {
  const sample = readBlocks().find((b) => b.ai.some((f) => f.defaultEnabled));
  const fresh = {
    ...sample.ai[0],
    capability: "activity.talks",
    tool: "activity.talks",
    defaultEnabled: false,
  };
  for (const capability of [
    "people.find",
    "people.view",
    "people.introduce",
    "people.activity",
    "activity.organizer",
    "activity.mine",
  ]) {
    assert.throws(() => validateToolSources([{ ...sample, ai: [{ ...fresh, capability }] }]));
  }
  for (const tool of ["activity.organizer", "activity.person", "activity.mine"]) {
    assert.throws(() => validateToolSources([{ ...sample, ai: [{ ...fresh, tool }] }]));
  }
  assert.doesNotThrow(() => validateToolSources([{ ...sample, ai: [fresh] }]));
});
