import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  readSettings,
  readBlocks,
  validateToolSources,
  root,
  blocksRoot,
  settingsRoot,
} from "./catalog.mjs";
import { generate } from "./generate.mjs";
import { checkTemplates } from "./templates.mjs";
import { tsImport } from "tsx/esm/api";

const blocks = readBlocks();
const { template } = readSettings();
const demo = () => {
  const example = structuredClone(template.custom);
  delete example.default;
  example.id = example.kind = "art_walk";
  example.name = "街区漫游";
  example.creation = { ...example.creation, group: "walking", label: "街区漫游", order: 70 };
  example.phases = example.phases.slice(1, 2);
  example.phases[0].id = "greeting";
  example.phases[0].guide.steps = [];
  return example;
};

test("同一目录的单段新模板与旧起始配置并存，允许零小步", () => {
  const extra = demo();
  assert.doesNotThrow(() => checkTemplates({ ...template, [extra.id]: extra }, blocks));
  for (const count of [0, 13]) {
    const phases = Array.from({ length: count }, (_, i) => ({ ...extra.phases[0], id: "s" + i }));
    assert.throws(() => checkTemplates({ art_walk: { ...extra, phases } }, blocks), /12/);
  }
  extra.phases.push(extra.phases[0]);
  assert.throws(() => checkTemplates({ art_walk: extra }, blocks), /重复/);
});

function isolatedSources(t) {
  const schema = join(root, "packages/schema");
  const base = mkdtempSync(join(schema, ".template-test-"));
  t.after(() => {
    assert.equal(dirname(realpathSync(base)), realpathSync(schema));
    rmSync(base, { recursive: true });
  });
  for (const path of [
    blocksRoot,
    settingsRoot,
    "packages/schema/package.json",
    "packages/schema/src",
  ]) {
    cpSync(join(root, path), join(base, path), {
      recursive: true,
      filter: (source) => source !== join(schema, "src/generated"),
    });
  }
  return base;
}

test("只增加一个含 template.json 的目录，重新生成后新类型进入实际契约和建场分组", async (t) => {
  const base = isolatedSources(t);
  const extra = demo();
  const directory = join(base, settingsRoot, extra.id);
  mkdirSync(directory);
  writeFileSync(join(directory, "template.json"), JSON.stringify(extra));
  const summary = generate(base);
  assert.equal(summary.settings[0], Object.keys(template).length + 1);
  const url = pathToFileURL(join(base, "packages/schema/src/templates.ts")).href;
  const schema = await tsImport(url, import.meta.url);
  const added = schema.eventTemplate(extra.id);
  assert.deepEqual(added, extra);
  const group = schema.creationGroups().find(({ card }) => card.group === extra.creation.group);
  assert.deepEqual(group.templates, [extra]);
  assert.equal(group.card.label, "街区漫游");
  assert.equal(schema.startingTemplates.length, summary.settings[0]);
});

test("类型卡校验图标、颜色、文案、排序、参赛开关和谁能来，旧的无分组扩展仍可用", () => {
  const item = demo();
  const check = (extra) => checkTemplates({ [item.id]: extra }, blocks);
  for (const fields of [
    { group: "bad id" },
    { label: "" },
    { hint: " " },
    { example: "长".repeat(41) },
    { variant: " " },
    { mark: "html" },
    { order: 1.2 },
    { competition: "yes" },
    { colors: ["#112233"] },
    { colors: ["#aabbcc", "invalid"] },
    { unknown: true },
  ]) {
    assert.throws(() => check({ ...item, creation: { ...item.creation, ...fields } }), /creation/);
  }
  assert.throws(() => check({ ...item, setup: { ...item.setup, join: "anything" } }), /谁能来/);
  delete item.creation;
  assert.doesNotThrow(() => check(item));
});

test("同组模板的选项名和顺序需唯一，卡片与默认谁能来一致", () => {
  const item = demo();
  item.creation.variant = "走读";
  const second = structuredClone(item);
  second.id = second.kind = "art_ride";
  second.creation.variant = "骑行";
  second.order++;
  const check = (extra) => checkTemplates({ [item.id]: item, [second.id]: extra }, blocks);
  assert.doesNotThrow(() => check(second));
  for (const fields of [
    { variant: undefined },
    { variant: "走读" },
    { hint: "骑车" },
    { competition: true },
    { group: "biking" },
  ]) {
    assert.throws(
      () => check({ ...second, creation: { ...second.creation, ...fields } }),
      /重复|不一致/,
    );
  }
  assert.throws(() => check({ ...second, order: item.order }), /排序/);
  assert.throws(() => check({ ...second, setup: { ...second.setup, join: "roster" } }), /不一致/);
});

test("参赛选项不能导致接入已略过的上游、后续板块或错误资源", () => {
  const item = demo();
  const check = () => checkTemplates({ [item.id]: item }, blocks);
  const upstream = { kind: "team" };
  const downstream = { kind: "board", links: { teams: "team" } };
  item.initial = [upstream, downstream, { kind: "contest", links: { entries: "board" } }];
  item.creation.competition = true;
  for (const entry of ["individual", "team", "either"]) {
    upstream.by_entry = { [entry]: { omit: true } };
    delete downstream.by_entry;
    assert.throws(check, /未知的上游/);
    downstream.by_entry = { [entry]: { links: {} } };
    assert.doesNotThrow(check);
    delete upstream.by_entry;
    for (const links of [{ teams: "contest" }, { unknown: "team" }, { teams: "unknown" }]) {
      downstream.by_entry = { [entry]: { links } };
      assert.throws(check, /未知的上游/);
    }
  }
  downstream.by_entry = { solo: { links: {} } };
  assert.throws(check, /未知字段/);
  for (const change of [
    { omit: false },
    { omit: true, config: {} },
    { config: [] },
    { config: { "bad name": 1 } },
    { links: null },
  ]) {
    downstream.by_entry = { individual: change };
    assert.throws(check, /略过|对象|字段名/);
  }
  item.creation.competition = false;
  assert.throws(check, /参赛方式/);
});

test("拒绝未开启的上游和不匹配的资源", () => {
  const t = demo();
  t.initial = [{ kind: "lottery", links: { completions: "tasks" } }];
  assert.throws(() => checkTemplates({ art_walk: t }, blocks), /上游/);
  t.initial = [{ kind: "checkin" }, { kind: "lottery", links: { completions: "checkin" } }];
  assert.throws(() => checkTemplates({ art_walk: t }, blocks), /上游/);
});

function competitionWith(change) {
  const example = structuredClone(template.hackathon);
  example.id = example.kind = "town_games";
  change(example.competitionPlan, example);
  checkTemplates({ [example.id]: example }, blocks);
}

test("比赛步骤只随参赛开关生效，校验数量、编号、找人目标和每段文案", () => {
  assert.doesNotThrow(() => competitionWith(() => {}));
  for (const change of [
    (_, item) => (item.competitionPlan = null),
    (_, item) => {
      item.creation.competition = false;
      for (const board of item.initial) delete board.by_entry;
    },
    (plan) => (plan.extra = true),
    (plan) => (plan.phases = []),
    (plan) => (plan.phases = Array(13).fill(plan.phases[0])),
    (plan) => plan.phases.push(plan.phases[0]),
    (plan) => (plan.phases[0].id = "bad id"),
    (plan) => (plan.phases[0].link = "unregistered"),
    (plan) => (plan.phases[0].period = "missing"),
    (plan) => (plan.phases[0].layout = "missing"),
    (plan) => (plan.phases[0].label = " "),
    (plan) => (plan.phases[0].goal = "很".repeat(61)),
    (plan) => (plan.matchGoals = []),
    (plan) => (plan.matchGoals = [" "]),
    (plan) => (plan.matchGoals = ["很".repeat(41)]),
    (plan) => (plan.matchGoals = Array(11).fill("交流")),
  ])
    assert.throws(() => competitionWith(change), /competitionPlan/);
});

test("引导不得引用未知、被略去或绑定具体场次的入口", () => {
  for (const change of [
    (guide) => (guide.steps = Array(6).fill(guide.button)),
    (guide) => (guide.headline = ""),
    (guide) => (guide.via = "other"),
    (guide) => (guide.via = "team"),
    (guide) => (guide.button.label = " "),
    (guide) => (guide.button.target = "unknown"),
    (guide) => (guide.steps[0].target = "unknown"),
    (guide) => (guide.focus = ["unknown"]),
    (guide) => (guide.button.target = "team"),
    (guide) => (guide.steps[0].target = "team"),
    (guide) => (guide.focus = ["team"]),
    (guide) => (guide.focus = "board"),
    (guide) => (guide.focus_ids = ["first"]),
    (guide) => (guide.button.activity_id = "first"),
    (guide) => (guide.steps[0].activity_id = "first"),
    (guide) => (guide.button.href = "https://fiction.example"),
  ])
    assert.throws(() => competitionWith((plan) => change(plan.phases[0].guide)), /competitionPlan/);
});

test("读实际公共契约，模板不与镜头绑定，限制和实例引用同时生效", async () => {
  const s = await tsImport("../../packages/schema/src/index.ts", import.meta.url);
  const start = s.eventTemplate("academy");
  assert.equal(start.kind, "custom");
  assert.equal(start.setup.method, "student_code");
  assert.equal(s.startingTemplates.length, Object.keys(template).length);
  const phase = demo().phases[0];
  const config = {
    revision: 0,
    time_zone: "Asia/Shanghai",
    template_id: "custom",
    phases: [phase],
  };
  assert.equal(s.SavePhaseSchedule.parse(config).phases.length, 1);
  assert(!s.SavePhaseSchedule.safeParse({ ...config, phases: [] }).success);
  const custom = { id: "after", period: "live", layout: "welcome" };
  assert.deepEqual(s.phaseAttributes("academy", custom), { period: "live", layout: "welcome" });
  const guide = { ...phase.guide, steps: Array(5).fill(phase.guide.button) };
  assert.equal(s.PhaseGuide.parse(guide).steps.length, 5);
  assert(!s.PhaseGuide.safeParse({ ...guide, steps: Array(6).fill(phase.guide.button) }).success);
  assert(
    !s.PhaseGuide.safeParse({ ...guide, button: { ...guide.button, activity_id: "illegal" } })
      .success,
  );
  assert(!s.EventEntrances.safeParse({ order: ["one", "one"] }).success);
});

test("同一工具不能改名借用，共享能力不能扩大授权", () => {
  const [a] = blocks.filter((block) => block.kind === "lottery");
  const b = structuredClone(a);
  b.ai[0].read = "own_progress";
  assert.throws(() => validateToolSources([a, b]), /范围/);
  b.ai[0].capability = "activity.another";
  assert.throws(() => validateToolSources([a, b]), /借用/);
  b.engine = "records";
  assert.throws(() => validateToolSources([b]), /默认关闭/);
  b.ai.splice(1);
  delete b.ai[0].defaultEnabled;
  assert.throws(() => validateToolSources([b]), /借用/);
});
