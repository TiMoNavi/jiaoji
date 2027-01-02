import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { inspectRecords } from "./record-format.mjs";

const windows = new Set([
  "event.title",
  "event.time",
  "event.phase",
  "self.nickname",
  "self.avatar",
  "records.read",
  "records.write",
  "notify.request",
  "theme",
]);
const summary = new Set(["organizer.notes"]);

function fields(item, keys, name) {
  assert(item && typeof item === "object" && !Array.isArray(item), name + " 缺少说明");
  assert.deepEqual(Object.keys(item).sort(), keys.sort(), name + " 说明不完整或有未知字段");
}
function allow(values, catalog, name) {
  assert(
    Array.isArray(values) &&
      values.length &&
      values.every((key) => catalog.has(key)) &&
      new Set(values).size === values.length,
    name + " 包含未获准或重复的权限",
  );
}

function inspectWindow(block) {
  const spec = block.external;
  const name = block.kind + ".external";
  fields(spec, ["protocol", "surface", "permissions"], name);
  assert(
    spec.protocol === 1 && ["widget", "block"].includes(spec.surface),
    name + " 需要第 1 版隔离协议",
  );
  allow(spec.permissions, windows, name);
  assert(
    !block.ai.length && !block.integration && !block.automation,
    name + " 不能调用助手或其他板块",
  );
  inspectRecords({ ...block, external: undefined });
  const permitted = (key) => spec.permissions.includes(key);
  assert(
    permitted("records.write") === (block.collection.cardinality !== "none"),
    name + " 写入权限必须和提交规则一致",
  );
  assert(
    permitted("notify.request") === block.notifications.includes("activity_update"),
    name + " 通知权限不匹配",
  );
  assert(Array.isArray(block.collection.fields), name + " 需在说明中写出固定字段");
}

function inspectAutomation(block) {
  const spec = block.automation;
  const name = block.kind + ".automation";
  fields(spec, ["operation", "sources", "actor", "audience", "maximumFen", "publish"], name);
  allow(spec.sources, summary, name);
  assert(
    spec.operation === "summary" &&
      spec.actor === "organizer" &&
      spec.audience === "organizer" &&
      spec.publish === "confirm",
    name + " 仅支持主办方手动起草并确认的总结",
  );
  assert(
    Number.isSafeInteger(spec.maximumFen) && spec.maximumFen >= 10 && spec.maximumFen <= 10000,
    name + " 每场上限为 10 到 10000 分",
  );
  assert(
    !block.collection &&
      !block.integration &&
      !block.external &&
      !block.ai.length &&
      !block.notifications.length &&
      !block.recommendation.length &&
      !block.columns.length &&
      !block.provides.length &&
      !Object.keys(block.needs).length,
    name + " 不接受隐式取材或自动发布",
  );
  assert.deepEqual(block.pages, ["settings"], name + " 只能显示在主办方设置里");
  assert.deepEqual(block.settings, [], name + " 只支持手动开关");
  assert.deepEqual(block.actions, {}, name + " 不得声明其他操作");
}
/** 从板块来源与权限直接生成设置页草稿，不允许额外的取材或执行目标。 */
export function addAutomationDrafts(blocks, drafts) {
  for (const block of blocks) {
    if (block.engine !== "automation") continue;
    inspectAutomation(block);
    const id = block.kind;
    assert(!Object.hasOwn(drafts, id), id + " 与起草类型重名");
    drafts[id] = {
      id,
      host: "automation",
      title: block.title,
      target: "prepare_summary",
      sources: ["idea"],
      fields: [
        {
          key: "summary",
          label: "活动总结",
          hint: "从笔记中选取最能代表本次活动的一整句，原样保留条件和否定词，不加前后缀",
          length: 500,
          control: "text",
          required: true,
          policy: "verbatim",
        },
      ],
      questions: [],
      next: "核对无误后可以复制，只有你能看到这次草稿",
    };
  }
}
export function inspectIsolation(block) {
  if (block.engine === "external") return inspectWindow(block);
  if (block.engine === "automation") return inspectAutomation(block);
  assert(
    !Object.hasOwn(block, "external") && !Object.hasOwn(block, "automation"),
    block.kind + " 不能跨引擎声明权限",
  );
}

/** 只读取文本及版本指纹。外部脚本不写入产品包、不被构建进程导入。 */
export function readWindow(directory, block) {
  assert(block.engine === "external", "需要外部板块说明");
  assert(lstatSync(directory).isDirectory(), "只允许实体目录");
  const files = readdirSync(directory, { withFileTypes: true });
  assert(
    files.length === 2 &&
      files.every((file) => file.isFile() && ["block.json", "window.txt"].includes(file.name)),
    block.kind + " 只能放 block.json 与 window.txt",
  );
  const file = join(directory, "window.txt");
  const size = lstatSync(file).size;
  assert(size > 0 && size <= 65536, block.kind + " 外部程序需要在 64 KB 内");
  const source = new TextDecoder("utf-8", { fatal: true })
    .decode(readFileSync(file))
    .replaceAll("\r\n", "\n");
  assert(source.trim() && !source.includes("\0"), block.kind + " 外部程序须为 UTF-8 文本");
  const digest = createHash("sha256")
    .update(JSON.stringify(block))
    .update("\0")
    .update(source)
    .digest("hex");
  return { source, digest };
}
