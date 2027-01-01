import assert from "node:assert/strict";
import { inspectRecords } from "./record-format.mjs";
import { inspectIsolation } from "./isolation.mjs";

const names = /^[a-z][a-z0-9_]{1,31}$/;
const reserved = new Set([
  "profile",
  "recommend",
  "inbox",
  "connections",
  "announcement",
  "recap",
  "info",
  "registration",
  "materials",
  "members",
  "live",
  "intro",
  "news",
  "retry",
  "people",
  "manage",
  "reports",
  "ask",
  "home",
  "more",
]);
const engines = ["native", "records", "widget", "external", "automation"];
const resources = ["teams", "entries", "attendees", "sessions", "completions", "results"];
const audiences = ["member", "organizer"];
const allowedReads = new Set(["public", "self", "published", "own_progress", "totals"]);
const settings = new Set([
  "text",
  "long_text",
  "number",
  "options",
  "time",
  "toggle",
  "items",
  "choice",
  "image",
]);
const topLevel = new Set([
  "kind",
  "title",
  "label",
  "icon",
  "prop",
  "description",
  "version",
  "order",
  "engine",
  "settings",
  "actions",
  "access",
  "provides",
  "needs",
  "home",
  "notifications",
  "recommendation",
  "retention",
  "ai",
  "columns",
  "reportSummary",
  "pages",
  "collection",
  "integration",
  "assistantBeforeOpening",
  "automation",
  "external",
]);

export function checkProp(prop, path) {
  assert(
    typeof prop === "string" && /^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/.test(prop),
    path + " 图标文件名有误",
  );
}

export function inspectKey(value) {
  assert(
    typeof value === "string" &&
      names.test(value) &&
      !Object.hasOwn(Object.prototype, value) &&
      !["prototype", "then"].includes(value),
    "扩展代号不合法 " + value,
  );
}

function plain(obj, where) {
  assert(obj && typeof obj === "object" && !Array.isArray(obj), where + " 应为一份对象");
}

function list(value, where) {
  assert(Array.isArray(value), where + " 应为列表");
  return value;
}

function text(value, where, limit = 80) {
  assert(
    typeof value === "string" && value.trim().length && value.length <= limit,
    where + " 缺少有效文字",
  );
}

function onlyKeys(value, keys, where) {
  plain(value, where);
  for (const key of Object.keys(value)) assert(keys.has(key), where + " 不支持字段 " + key);
}

function inspectAI(feature, kind) {
  const where = kind + ".ai";
  onlyKeys(
    feature,
    new Set([
      "capability",
      "tool",
      "label",
      "description",
      "read",
      "audience",
      "order",
      "defaultEnabled",
    ]),
    where,
  );
  if (feature.defaultEnabled !== undefined)
    assert(typeof feature.defaultEnabled === "boolean", where + " 默认权限只接受布尔值");
  if (feature.order !== undefined)
    assert(Number.isSafeInteger(feature.order), where + " 需要有效排序值");
  assert(
    feature.capability.startsWith("activity.") || feature.capability.startsWith("people."),
    where + " 能力需属于现场或本场公开轨迹",
  );
  const toolName = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;
  for (const key of ["capability", "tool"])
    assert(toolName.test(feature[key]), where + " 需要合法的 " + key);
  assert(feature.tool.startsWith("activity."), where + " 不能借用其他服务的工具");
  assert(allowedReads.has(feature.read), where + " 不允许读取 " + feature.read);
  assert(audiences.includes(feature.audience), where + " 身份不正确");
  text(feature.label, where + ".label", 28);
  text(feature.description, where + ".description", 100);
}

function inspectSettings(block) {
  const known = new Set();
  for (const field of list(block.settings, block.kind + ".settings")) {
    onlyKeys(
      field,
      new Set([
        "key",
        "label",
        "control",
        "required",
        "max",
        "min",
        "choices",
        "hint",
        "default",
        "private",
      ]),
      block.kind + ".settings",
    );
    inspectKey(field.key);
    if (field.private !== undefined) {
      assert(["omit", "empty_list"].includes(field.private), field.key + " 未知的设置可见性");
      assert(
        field.private !== "empty_list" || field.control === "items",
        field.key + " 只允许对多项设置清空列表",
      );
    }
    assert(!known.has(field.key), block.kind + " 重复设置 " + field.key);
    known.add(field.key);
    text(field.label, field.key, 40);
    assert(settings.has(field.control), field.key + " 未知的表单控件");
  }
}

function inspectAccess(block) {
  const { kind } = block;
  plain(block.actions, kind + ".actions");
  for (const [key, roles] of Object.entries(block.actions)) {
    inspectKey(key);
    assert(
      list(roles, kind + ".actions." + key).length &&
        roles.every((role) => [...audiences, "onsite"].includes(role)),
      key + " 的操作角色不正确",
    );
  }
  plain(block.access, kind + ".access");
  for (const role of audiences) text(block.access[role], kind + ".access." + role, 120);
  for (const field of ["notifications", "recommendation", "columns", "provides", "pages"]) {
    const values = list(block[field], kind + "." + field);
    assert(values.length === new Set(values).size, kind + "." + field + " 重复");
    for (const value of values) text(value, kind + "." + field, 40);
  }
  assert(
    !block.notifications.includes("activity_update") || block.notifications.length === 1,
    kind + " 的开放提醒不能和专属通知共用入口",
  );
  plain(block.needs, kind + ".needs");
  for (const resource of [...block.provides, ...Object.values(block.needs)])
    assert(resources.includes(resource), kind + " 未知资源 " + resource);
  for (const item of list(block.ai, kind + ".ai")) inspectAI(item, kind);
}

export function inspectBlock(block, kind) {
  inspectKey(kind);
  onlyKeys(block, topLevel, kind);
  assert.equal(block.kind, kind, kind + " 的 kind 应与目录名相同");
  assert(!reserved.has(kind), kind + " 与系统入口重名");
  if (block.assistantBeforeOpening !== undefined)
    assert(
      block.engine === "native" && typeof block.assistantBeforeOpening === "boolean",
      kind + " 不能在开放前提供信息",
    );
  assert(engines.includes(block.engine), kind + " 的 engine 不正确");
  assert(Number.isInteger(block.version) && block.version > 0, kind + " 需要版本号");
  assert(Number.isSafeInteger(block.order), kind + " 需要整数排序");
  for (const key of ["title", "label", "description"])
    text(block[key], kind + "." + key, key === "description" ? 100 : 30);
  if (block.prop !== undefined) checkProp(block.prop, kind);
  text(block.icon, kind + ".icon", 1000);
  assert(
    /^[Mm][MmLlAaVvHhSsQqZzCcTtEe0-9.+,\s-]*$/.test(block.icon),
    kind + " 图标必须是 SVG 路径数据",
  );
  if (block.reportSummary) {
    assert(block.engine === "native", kind + " 不能声明内置汇总表");
    onlyKeys(block.reportSummary, new Set(["title", "columns"]), kind + ".reportSummary");
    text(block.reportSummary.title, kind + ".reportSummary.title", 30);
    for (const name of list(block.reportSummary.columns, kind + ".reportSummary.columns"))
      text(name, kind + " 的汇总报表列名", 40);
  }
  plain(block.home, kind + ".home");
  text(block.home.detail, kind + ".home.detail", 40);
  plain(block.retention, kind + ".retention");
  assert(["event", "thirty_days"].includes(block.retention.period), kind + " 需要明确保存期限");
  assert(
    ["remove", "anonymize", "no_personal_data"].includes(block.retention.erasure),
    kind + " 需要声明注销行为",
  );
  inspectSettings(block);
  inspectAccess(block);
  if (block.engine === "records") inspectRecords(block);
  inspectIsolation(block);
}
