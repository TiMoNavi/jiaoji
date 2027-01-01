import assert from "node:assert/strict";
import { inspectKey, checkProp } from "./validate.mjs";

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
  "artwork",
  "variant",
  "competition",
];
const marks = ["circles", "cup", "screen", "columns", "cap", "plus"];
const phaseFields = [
  "prop",
  "id",
  "label",
  "goal",
  "period",
  "layout",
  "guide",
  "legacySteps",
  "replaceLegacyButton",
  "readOnlyFallback",
];
// 主页本身的入口。板块和小组件从本次读到的说明中取得，不能依赖上一次生成的索引。
const destinations = new Set([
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
]);

function fields(value, where, allowed) {
  assert(value && typeof value === "object" && !Array.isArray(value), where + " 需要对象");
  if (allowed) {
    for (const field of Object.keys(value))
      assert(allowed.includes(field), where + " 未知字段 " + field);
  }
}

function checkArtwork(artwork, where) {
  if (artwork === undefined) return;
  fields(artwork, where, ["scene", "colors"]);
  assert(
    typeof artwork.scene === "string" && /^scene-[a-z0-9][a-z0-9_-]{0,39}$/.test(artwork.scene),
    where + " 场景文件名有误",
  );
  assert(
    Array.isArray(artwork.colors) &&
      artwork.colors.length === 3 &&
      artwork.colors.every((value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)),
    where + " 需要三个天空颜色值",
  );
}

function checkCard(item) {
  const card = item.creation;
  if (card === undefined) return;
  const where = item.id + ".creation";
  fields(card, where, cardFields);
  checkArtwork(card.artwork, where + ".artwork");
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
  return earlier;
}

function text(value, max, where) {
  assert(
    typeof value === "string" && value.trim() && value.trim().length <= max,
    where + " 文案有误",
  );
}

function checkPrompt(prompt, available, where) {
  fields(prompt, where, ["label", "target"]);
  text(prompt.label, 32, where + ".label");
  assert(
    destinations.has(prompt.target) || available.has(prompt.target),
    where + " 不认识的操作入口 " + prompt.target,
  );
}

function checkGuide(guide, available, where) {
  fields(guide, where, ["headline", "steps", "button", "focus", "via"]);
  text(guide.headline, 40, where + ".headline");
  assert(["discover", "talk", "team"].includes(guide.via), where + " 找人方式有误");
  assert(Array.isArray(guide.steps) && guide.steps.length <= 5, where + " 小步最多 5 个");
  checkPrompt(guide.button, available, where + ".button");
  for (const step of guide.steps) checkPrompt(step, available, where + ".steps");
  assert(Array.isArray(guide.focus) && guide.focus.length <= 32, where + " 突出入口有误");
  for (const kind of guide.focus) assert(available.has(kind), where + " 不认识的突出入口 " + kind);
}

function checkProgram(program, available, where, competition = false) {
  const { phases, matchGoals } = program;
  assert(
    Array.isArray(phases) && phases.length >= 1 && phases.length <= 12,
    where + " 应有 1 到 12 段",
  );
  assert(
    Array.isArray(matchGoals) && matchGoals.length <= 10 && (!competition || matchGoals.length > 0),
    where + " 找人目标数量有误",
  );
  for (const goal of matchGoals) text(goal, 40, where + ".matchGoals");
  const ids = new Set();
  for (const phase of phases) {
    fields(phase, where + ".phases", phaseFields);
    assert(
      typeof phase.id === "string" && key.test(phase.id) && !ids.has(phase.id),
      where + " 步骤编号无效或重复",
    );
    ids.add(phase.id);
    const path = where + "." + phase.id;
    if (phase.prop !== undefined) checkProp(phase.prop, path);
    text(phase.label, 20, path + ".label");
    text(phase.goal, 60, path + ".goal");
    assert(["before", "live", "after"].includes(phase.period), path + " 缺少步骤属性");
    assert(
      ["welcome", "recruiting", "workshop", "showcase", "review"].includes(phase.layout),
      path + " 步骤布局有误",
    );
    checkGuide(phase.guide, available, path + ".guide");
    if (phase.readOnlyFallback !== undefined)
      checkPrompt(phase.readOnlyFallback, available, path + ".readOnlyFallback");
  }
}

function checkCompetition(item, available) {
  const plan = item.competitionPlan;
  const where = item.id + ".competitionPlan";
  if (plan !== undefined) {
    assert(item.creation?.competition === true, where + " 仅开启参赛选项后可设置比赛步骤");
    fields(plan, where, ["phases", "matchGoals"]);
  }
  if (!item.creation?.competition) return;
  const shared = new Set(available.keys());
  for (const entry of entries) {
    const present = connections(item, available, entry);
    for (const kind of shared)
      if (available.get(kind).engine !== "widget" && !present.has(kind)) shared.delete(kind);
  }
  // 三种参赛方式共用一套步骤，不能引导个人参赛者进入已略去的板块。
  if (plan === undefined) return;
  checkProgram(plan, shared, where, true);
  for (const { guide } of plan.phases)
    assert(!available.has(guide.via) || shared.has(guide.via), where + " 找人方式引用已略去的入口");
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
    checkProgram(item, available, id);
    for (const step of item.initial) checkChoices(step, item);
    connections(item, available);
    checkCompetition(item, available);
  }
  checkGroups(Object.values(templates));
}
