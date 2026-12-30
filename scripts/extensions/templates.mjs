import assert from "node:assert/strict";
import { inspectKey } from "./validate.mjs";

const key = /^[a-z][a-z0-9_-]{0,30}$/;
const entries = ["individual", "team", "either"];
const cardFields = [
  "group",
  "label",
  "hint",
  "example",
  "order",
  "mark",
  "colors",
  "variant",
  "competition",
];
const marks = ["circles", "cup", "screen", "columns", "cap", "plus"];

function fields(value, where, allowed) {
  assert(value && typeof value === "object" && !Array.isArray(value), where + " 需要对象");
  if (allowed) {
    for (const field of Object.keys(value))
      assert(allowed.includes(field), where + " 未知字段 " + field);
  }
}

function checkCard(item) {
  const card = item.creation;
  if (card === undefined) return;
  const where = item.id + ".creation";
  fields(card, where, cardFields);
  assert(typeof card.group === "string" && key.test(card.group), where + " 分组编号有误");
  assert(Number.isSafeInteger(card.order), where + " 需要整数排序");
  assert(marks.includes(card.mark), where + " 图标有误");
  assert(
    Array.isArray(card.colors) &&
      card.colors.length === 2 &&
      card.colors.every((value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)),
    where + " 需要两个颜色值",
  );
  for (const [name, max] of Object.entries({ label: 16, hint: 40, example: 40, variant: 16 })) {
    const text = card[name];
    if (name === "variant" && text === undefined) continue;
    assert(
      typeof text === "string" && text.trim() && text.trim().length <= max,
      where + "." + name + " 文案有误",
    );
  }
  assert(
    card.competition === undefined || typeof card.competition === "boolean",
    where + " 参赛开关有误",
  );
}

function checkGroups(templates) {
  const groups = new Map();
  const labels = new Map();
  for (const item of templates) {
    checkCard(item);
    const card = item.creation;
    const group = card?.group ?? item.id;
    const label = (card?.label ?? item.name).trim();
    assert(!labels.has(label) || labels.get(label) === group, item.id + " 活动类型名称重复");
    labels.set(label, group);
    const members = groups.get(group) ?? [];
    members.push(item);
    groups.set(group, members);
  }
  for (const [name, members] of groups) {
    if (members.length < 2) continue;
    const variants = new Set();
    const orders = new Set();
    let common;
    for (const item of members) {
      const { variant, ...rest } = item.creation ?? {};
      assert(variant && !variants.has(variant.trim()), name + " 的选项名称缺失或重复");
      assert(!orders.has(item.order), name + " 组内的模板排序不能重复");
      variants.add(variant.trim());
      orders.add(item.order);
      const shared = { competition: false, ...rest, join: item.setup.join };
      common ??= shared;
      assert.deepEqual(shared, common, name + " 同组卡片或默认谁能来不一致");
    }
  }
}

function checkChoices(item, template) {
  const where = template.id + ".initial";
  fields(item, where, ["kind", "links", "by_entry"]);
  if (item.by_entry === undefined) return;
  assert(template.creation?.competition, where + " 仅开启参赛选项后可按参赛方式调整");
  fields(item.by_entry, where + ".by_entry", entries);
  for (const [entry, change] of Object.entries(item.by_entry)) {
    const path = where + "." + item.kind + "." + entry;
    fields(change, path, ["omit", "config", "links"]);
    if (change.omit !== undefined)
      assert(
        change.omit === true && Object.keys(change).length === 1,
        path + " 略过板块时不能再配置",
      );
    if (change.config !== undefined) {
      fields(change.config, path + ".config");
      assert(
        Object.keys(change.config).every((name) => key.test(name)),
        path + " 配置字段名有误",
      );
    }
  }
}

// 覆盖中的空 links 清空原有连接。省略 links 才沿用默认上游。
function connections(template, blocks, entry) {
  const earlier = new Set();
  const where = template.id + (entry ? "." + entry : "");
  for (const item of template.initial) {
    const change = entry && item.by_entry?.[entry];
    if (change?.omit) continue;
    const block = blocks.get(item.kind);
    assert(block && block.engine !== "widget", where + " 找不到起始板块 " + item.kind);
    const links = change?.links === undefined ? item.links : change.links;
    if (links !== undefined) fields(links, where + "." + item.kind + ".links");
    for (const [slot, linked] of Object.entries(links ?? {})) {
      const resource = block.needs[slot];
      assert(
        Object.hasOwn(block.needs, slot) &&
          earlier.has(linked) &&
          blocks.get(linked).provides.includes(resource),
        where + "." + item.kind + " 未知的上游 " + slot,
      );
    }
    earlier.add(block.kind);
  }
}

export function checkTemplates(templates, blocks) {
  const available = new Map(blocks.map((item) => [item.kind, item]));
  for (const item of Object.values(templates)) {
    const id = item.id;
    assert(["open", "approval", "roster"].includes(item.setup?.join), id + " 需要指定谁能来");
    inspectKey(item.kind);
    assert(
      Object.hasOwn(templates, item.kind) && templates[item.kind].kind === item.kind,
      id + " 的类型缺少对应起始配置",
    );
    assert(Number.isSafeInteger(item.order), id + " 需要排序值");
    assert(Array.isArray(item.initial) && item.initial.length <= 20, id + " 需要起始板块清单");
    assert(
      Array.isArray(item.phases) && item.phases.length >= 1 && item.phases.length <= 12,
      id + " 应有 1 到 12 段",
    );
    const ids = new Set();
    for (const phase of item.phases) {
      assert(
        typeof phase.id === "string" && key.test(phase.id) && !ids.has(phase.id),
        id + " 步骤编号无效或重复",
      );
      ids.add(phase.id);
      assert(["before", "live", "after"].includes(phase.period), id + " 缺少步骤属性");
      assert(
        Array.isArray(phase.guide?.steps) && phase.guide.steps.length <= 5,
        id + " 小步最多 5 个",
      );
      for (const kind of phase.guide.focus)
        assert(available.has(kind), id + " 不认识的突出入口 " + kind);
    }
    for (const step of item.initial) checkChoices(step, item);
    connections(item, available);
    if (item.creation?.competition) {
      for (const entry of entries) connections(item, available, entry);
    }
  }
  checkGroups(Object.values(templates));
}
