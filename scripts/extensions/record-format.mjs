import assert from "node:assert/strict";

const keys = new Set([
  "cardinality",
  "visibility",
  "fields",
  "submitLabel",
  "withdrawLabel",
  "exportFields",
]);
const fieldKeys = new Set(["id", "label", "type", "required", "choices"]);

function unique(items, limit) {
  return Array.isArray(items) && items.length <= limit && new Set(items).size === items.length;
}

function title(value, limit = 60) {
  return typeof value === "string" && value.trim() && value.length <= limit;
}

function fieldValid(f) {
  if (!f || typeof f !== "object" || Object.keys(f).some((key) => !fieldKeys.has(key)))
    return false;
  if (typeof f.id !== "string" || !/^[a-z][a-z0-9_]{0,29}$/.test(f.id)) return false;
  if (Object.hasOwn(Object.prototype, f.id) || f.id === "prototype") return false;
  if (!title(f.label) || (f.required !== undefined && typeof f.required !== "boolean"))
    return false;
  if (f.type === "short" || f.type === "long") return f.choices === undefined;
  if (f.type !== "single" && f.type !== "multiple") return false;
  return (
    unique(f.choices, 20) &&
    f.choices.length >= 2 &&
    f.choices.every((c) => title(c) && c === c.trim())
  );
}

function fieldList(collection, where) {
  const { fields, exportFields } = collection;
  if (fields === "questions" || fields === "options") {
    assert(
      exportFields === undefined && collection.cardinality === "one",
      where + " 动态题目只接受每人一份",
    );
    assert(
      collection.visibility === (fields === "questions" ? "self" : "totals"),
      where + " 不得公开答卷或投票人",
    );
    return;
  }
  assert(Array.isArray(fields) && fields.every(fieldValid), where + " 需要有效字段");
  const names = fields.map((f) => f.id);
  assert(
    unique(names, 20) &&
      unique(
        fields.map((f) => f.label),
        20,
      ),
    where + " 字段名与标题不能重复",
  );
  assert(
    (names.length === 0) === (collection.cardinality === "none"),
    where + " 仅只读板块可不填字段",
  );
  if (exportFields !== undefined)
    assert(
      unique(exportFields, 20) && exportFields.every((id) => names.includes(id)),
      where + " 不能导出未登记的内容",
    );
}

function rules(block, c, where) {
  const expected = c.cardinality === "none" ? [] : ["submit", "withdraw"];
  assert.deepEqual(
    Object.keys(block.actions).sort(),
    expected,
    where + " 可写板块仅允许提交及撤回",
  );
  for (const action of expected)
    assert.deepEqual(
      [...block.actions[action]].sort(),
      ["member", "organizer"],
      where + " 需要已入场的提交者",
    );
  assert(
    !Object.keys(block.needs).length && !block.provides.length,
    where + " 不向其他板块提供答卷",
  );
  assert(!block.recommendation.length, where + " 不得提供个人推荐资料");
  assert(
    block.notifications.every((n) => n === "activity_update"),
    where + " 仅可请求板块更新通知",
  );
  assert(!block.external && !block.automation && !block.integration, where + " 不可借用其他引擎");
  if (c.cardinality !== "none")
    assert(block.retention.erasure === "remove", where + " 注销时须移除本人的文字和选择");
  assert(block.retention.period === "event", where + " 只允许随本场清理");
  for (const f of block.settings)
    if (["body", "image", "questions", "options"].includes(f.key))
      assert(f.private === "omit", where + " 题目、内容和图片须在授权后从视图提供");
  for (const feature of block.ai)
    assert(
      feature.read === "totals" || (feature.read === "public" && c.cardinality === "none"),
      where + " 只能读取合计或只读图文的公开文字",
    );
}

export function inspectRecords(block) {
  const where = block.kind + ".collection";
  const c = block.collection;
  assert(c && typeof c === "object" && !Array.isArray(c), where + " 缺少记录规则");
  assert(
    Object.keys(c).every((k) => keys.has(k)),
    where + " 出现未知字段",
  );
  assert(["none", "one", "many"].includes(c.cardinality), where + " 需要说明每人可交几份");
  assert(["self", "members", "totals"].includes(c.visibility), where + " 需要说明可见范围");
  if (c.submitLabel !== undefined) assert(title(c.submitLabel, 20), where + " 提交文字过长");
  if (c.withdrawLabel !== undefined) assert(title(c.withdrawLabel, 20), where + " 撤回文字过长");
  fieldList(c, where);
  rules(block, c, where);
}
