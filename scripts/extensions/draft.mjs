import assert from "node:assert/strict";
import { inspectKey } from "./validate.mjs";

// 这些是已授权的写入操作和表单上限，不按某份说明的目录名分支。
const targets = {
  prepare_recap: {
    host: "recap",
    sources: ["verified_facts"],
    suggestions: {},
    facts: { text: 400 },
    required: "text",
    select: true,
  },
  prepare_event: {
    host: "event",
    sources: ["idea"],
    suggestions: {
      title: 40,
      subtitle: 60,
      description: 2000,
      keywords: 43,
      audience: 200,
      kind: 32,
    },
    facts: { starts_at: 50, ends_at: 50, location: 80, fee: 30, capacity: 5 },
    required: "title",
  },
  create_team: {
    host: "team",
    sources: ["idea", "own_publication", "event_brief"],
    suggestions: { name: 30, idea: 200, recruiting: 200 },
    facts: { progress: 200, gaps: 247 },
    required: "name",
  },
  submit_project: {
    host: "project",
    sources: ["idea", "linked_team"],
    suggestions: { title: 40, tagline: 80, summary: 500 },
    facts: { progress: 200, gaps: 247 },
    required: "title",
  },
};

function text(value, size) {
  assert(
    typeof value === "string" && value.trim() && value.length <= size && !/[\p{Cc}]/u.test(value),
    "起草说明文字不正确",
  );
}
function shape(value, keys) {
  assert(value && typeof value === "object" && !Array.isArray(value), "起草说明需要对象");
  assert(
    Object.keys(value).every((k) => keys.split(" ").includes(k)),
    "起草说明含未授权的设置",
  );
}
function unique(values, max) {
  assert(
    Array.isArray(values) && values.length <= max && new Set(values).size === values.length,
    "起草设置过多或重复",
  );
}

function inspectField(field, target) {
  shape(field, "key label control length required policy hint");
  inspectKey(field.key);
  text(field.label, 24);
  if (field.hint !== undefined) text(field.hint, 90);
  if (field.required !== undefined)
    assert(typeof field.required === "boolean", "必填标志应为布尔值");
  if (target.select)
    assert(field.policy === "select" && field.control === "text", "回顾只允许选择核实过的事实");
  else assert(["suggest", "verbatim", "manual"].includes(field.policy), "起草字段需要权限");
  const limits =
    field.policy === "suggest" ? target.suggestions : { ...target.suggestions, ...target.facts };
  assert(Object.hasOwn(limits, field.key), "起草字段越权，自述事实不能由 AI 代写");
  assert(
    Number.isInteger(field.length) && field.length > 0 && field.length <= limits[field.key],
    "超出表单长度",
  );
  assert(["line", "text", "tags", "choice"].includes(field.control), "起草控件不正确");
}

function inspectQuestion(q) {
  shape(q, "key label options");
  inspectKey(q.key);
  text(q.label, 50);
  unique(q.options, 6);
  assert(q.options.length >= 2, "补问应给出可选项");
  for (const option of q.options) text(option, 60);
}

export function inspectDraft(draft) {
  shape(draft, "id host title target fields questions sources next");
  inspectKey(draft.id);
  assert(typeof draft.target === "string" && Object.hasOwn(targets, draft.target), "未知起草操作");
  const target = targets[draft.target];
  assert(draft.host === target.host, "起草位置不匹配");
  text(draft.title, 24);
  text(draft.next, 45);
  unique(draft.sources, 3);
  assert(
    draft.sources.includes(target.sources[0]) &&
      draft.sources.every((s) => target.sources.includes(s)),
    "起草资料越权",
  );
  assert(Array.isArray(draft.fields) && Array.isArray(draft.questions), "缺少字段或补问信息");
  if (target.select) assert(!draft.questions.length, "核实过的事实不能附加补问");
  for (const field of draft.fields) inspectField(field, target);
  for (const question of draft.questions) inspectQuestion(question);
  unique(
    draft.fields.map((f) => f.key),
    16,
  );
  unique(
    draft.questions.map((q) => q.key),
    2,
  );
  assert(
    draft.fields.some((f) => f.key === target.required && f.required),
    "缺少必填的名称",
  );
}
