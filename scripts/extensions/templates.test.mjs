import { test } from "node:test";
import assert from "node:assert/strict";
import { readSettings, readBlocks, validateToolSources } from "./catalog.mjs";
import { checkTemplates } from "./templates.mjs";
import { tsImport } from "tsx/esm/api";

const blocks = readBlocks();
const { template } = readSettings();
const demo = () => {
  const example = structuredClone(template.custom);
  delete example.default;
  example.id = example.kind = "art_walk";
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

test("拒绝未开启的上游和不匹配的资源", () => {
  const t = demo();
  t.initial = [{ kind: "lottery", links: { completions: "tasks" } }];
  assert.throws(() => checkTemplates({ art_walk: t }, blocks), /上游/);
  t.initial = [{ kind: "checkin" }, { kind: "lottery", links: { completions: "checkin" } }];
  assert.throws(() => checkTemplates({ art_walk: t }, blocks), /上游/);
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
