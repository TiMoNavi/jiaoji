import assert from "node:assert/strict";
import { test } from "node:test";
import ts from "typescript";
import { baseline } from "./extension-baseline.mjs";
import { extensionGuard } from "./extension-guard.mjs";
import { counts, definitions } from "./extension-scope.mjs";

const settings = {
  template: {
    trek: {
      id: "trek",
      kind: "trek",
      name: "定向徒步",
      display: { title: "轻装徒步" },
      creation: { group: "outdoor", label: "户外活动", variant: "徒步" },
      phases: [{ id: "summit" }, { id: "after" }, { id: "signup" }, { id: "demo" }],
      competitionPlan: { phases: [{ id: "finish_line" }] },
    },
    casual: { id: "casual", kind: "casual", phases: [{ id: "team" }] },
  },
};
const blocks = ["sundial", "team", "schedule", "album"].map((kind) => ({ kind }));
const catalog = definitions(blocks, settings);
const home = "apps/api/src/home/build.ts";
const app = "apps/app/lib/next.ts";
const site = "apps/site/src/event.tsx";
const service = "services/activity/src/tools.ts";
const feature = "packages/features/discovery/src/discover/open.ts";
const moduleFile = (name) => "services/activity/src/modules/" + name + "/index.ts";

function feed(guard, files) {
  for (const [file, source] of Object.entries(files)) {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    assert.equal(tree.parseDiagnostics.length, 0, file);
    guard.observe(file, tree);
  }
}

function violations(files) {
  const guard = extensionGuard(catalog);
  feed(guard, files);
  return guard.results();
}

function expect(file, source, expected) {
  const result = violations({ [file]: source });
  assert.ok(
    result.some(({ detail }) => detail === expected),
    source + " -> " + JSON.stringify(result),
  );
}

test("由实际说明读新名字，覆盖主页、手机、站点、其他功能包和后端", () => {
  const results = violations({
    [home]: 'if (slot.kind === "sundial") draw();',
    [app]: 'switch (item.kind) {case "album": show()}',
    [site]: 'const card = <p>{templateId !== "trek" && content}</p>',
    [feature]: 'if (requested == "team") direct();',
    [service]: 'eq(activities.kind, "schedule")',
  });
  assert.deepEqual(counts(results.map((issue) => issue.file)), {
    主页: 1,
    其他前端: 3,
    后端: 1,
    合计: 5,
  });
  assert.deepEqual(violations({ [home]: 'if (slot.kind === "not_registered") draw()' }), []);
});

test("活动的分组、卡片名称和组内选项不能决定公共流程，展示声明和普通文案可以", () => {
  expect(site, 'if (group.card.group === "outdoor") add()', "outdoor");
  expect(app, 'if (template.id === "trek") redirect()', "trek");
  expect(feature, 'switch (item.creation.label) { case "户外活动": add() }', "户外活动");
  expect(home, 'if (creationCard(item).variant === "徒步") hide()', "徒步");
  expect(service, 'if ("定向徒步" === template.name) change()', "定向徒步");
  expect(home, "const cards = {outdoor: render}; cards[card.group]()", "outdoor");
  expect(site, 'const { label: title } = card; if (title === "户外活动") add()', "户外活动");
  expect(feature, 'function show(x: StartingTemplate) { return x.id === "trek" }', "trek");
  expect(app, 'const eventTypes = ["轻装徒步"]', "轻装徒步");
  assert.deepEqual(
    violations({
      [site]: '<span title="定向徒步">户外活动</span>',
      [feature]:
        "if (card.group === chosen) show(card.label); const choice = card.variant ?? item.name;",
      [app]: 'const tip = "徒步"; const examples = ["户外活动", "轻装徒步"]',
      [service]: 'if (customer.group === "outdoor") notify()',
    }),
    [],
  );
});

test("能识别类型声明中的卡片字段和模板标题", () => {
  expect(app, 'function f(x: CreationCard) {return x.group === "outdoor"}', "outdoor");
  expect(feature, 'function f(x: CreationCard) {return x.variant === "徒步"}', "徒步");
  expect(site, 'if (eventTemplate(current).display.title === "轻装徒步") show()', "轻装徒步");
  expect(
    home,
    'function f(x: StartingTemplate) {return x.display.title === "轻装徒步"}',
    "轻装徒步",
  );
});

test("沿模板函数、数组迭代和别名识别类型，也保留对原板块名的检查", () => {
  expect(feature, 'startingTemplates.find(t => t.id === "trek")', "trek");
  expect(service, 'if (eventTemplate(current).name === "定向徒步") add()', "定向徒步");
  expect(
    app,
    'creationGroups().some(c => c.templates.some(t => t.name === "定向徒步"))',
    "定向徒步",
  );
  expect(
    service,
    'const all = startingTemplates.filter(visible); all.some(({id}) => id === "trek")',
    "trek",
  );
  expect(
    feature,
    'const current = startingTemplates.at(0); if (current.id === "trek") post()',
    "trek",
  );
  expect(
    feature,
    'const all = startingTemplates; for (const t of all) if(t.kind === "trek") render()',
    "trek",
  );
  expect(
    app,
    'function f(items: StartingTemplate[]) {return items.find(t => t.id === "trek")}',
    "trek",
  );
  for (const field of ["event.kind", "template.kind", "group", "variant"]) {
    expect(home, "if (" + field + ' === "sundial") draw()', "sundial");
  }
  assert.deepEqual(
    violations({
      [app]: 'const rows = customers.filter(visible); rows.find(t => t.id === "trek");',
      [site]: 'if (candidate.name === "定向徒步") openNote()',
    }),
    [],
  );
});

test("别名、重命名、模板拼接、反向比较、括号和枚举仍可识别", () => {
  expect(
    app,
    'const { kind: selected } = item; const id = "sun"+"dial"; if (id !== selected) hide()',
    "sundial",
  );
  expect(
    site,
    'const keys = Object.freeze({ next: "trek" }); if (keys["next"] === event.template_id) show()',
    "trek",
  );
  expect(
    feature,
    'enum Name { Show = "album" } const current = item["kind"]; if (Name.Show == current) show()',
    "album",
  );
  expect(
    home,
    'const a = { item: "schedule" } as const; const {item:name} = a; if (pick === name) draw()',
    "schedule",
  );
  expect(service, 'function fn(different: ActivityKind) { return different === "team"; }', "team");
  expect(home, 'const key = "te"; if (row.kind === `${key}am`) draw()', "team");
});

test("跨文件常量改名，先看到调用方也能查", () => {
  const result = violations({
    [app]: 'import { choice as alias } from "./choice.js"; if (item.kind === alias) hide()',
    "apps/app/lib/choice.ts": 'export const choice = "sundial" as const;',
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].detail, "sundial");
  assert.equal(result[0].file, app);
});

test("固定名单、手写表、单项查表和板块间调用", () => {
  expect(home, 'const show = ["team", "album"] as const;', "album");
  expect(site, 'const keys = {a: "schedule", b: "sundial"};', "schedule");
  expect(feature, "const actions = { team: run, sundial: fly };", "team");
  expect(app, 'const fixed = ["album"]; const on = fixed.includes(item.kind);', "album");
  expect(service, 'const keys = new Set(["team"]); if (keys.has(item.kind)) stop()', "team");
  expect(home, 'const table = new Map([["team", select]]); table.get(slot.kind)', "team");
  expect(feature, 'const table = { ["album"]: label }; table[item.kind]', "album");
  expect(app, "Object.hasOwn({album: action}, row.kind)", "album");
  expect(site, 'const names=[{kind:"album"}, {kind:"schedule"}];', "schedule");
  expect(feature, 'type Kind = "team" | "sundial";', "sundial");
  expect(service, 'const keys = z.enum(["team","album"])', "album");
  expect(service, 'getBlock("sundial");', "sundial");
  expect(site, 'const link = <Route panel="sundial" />;', "sundial");
  expect(site, 'const table = new Map(); table.set("team", render)', "team");
  expect(app, 'goBack(path, "schedule")', "schedule");
  expect(home, 'const blocks = ["album"]', "album");
});

test("步骤按声明和编号识别，可用首项、期间、活动长度及主办方设置", () => {
  expect(service, 'if (phase.id === "summit") start()', "summit");
  expect(service, 'if (phase.id === "finish_line") stop()', "finish_line");
  expect(app, 'if (event.current_phase === "finish_line") show()', "finish_line");
  expect(home, 'switch (plan.current_phase) { case "after": end() }', "after");
  expect(site, 'const labels = ["summit"]; labels.includes(step.id)', "summit");
  expect(feature, "const step = phases[4]", "4");
  expect(service, "const plan = { phases: z.array(phase).length(5) };", "5");
  expect(site, "if (phases.length === 5) render()", "5");
  expect(app, 'const item={ current_phase: "after" }', "after");
  expect(service, 'const id = template_id ?? "trek";', "trek");
  expect(feature, 'const [name] = useState<EventTemplateId>("trek")', "trek");
  assert.deepEqual(
    violations({
      [home]:
        'if (phase.period === "after" && phases.length <= 12) show(phases[0], phases.at(-1));',
      [feature]: "const step = form.current; if (step === 1) showNext();",
      [app]: "const phases = template.phases.map((item) => items[item.id]);",
    }),
    [],
  );
});

test("时间线、计划与 EventPhase 类型都不能固定步骤名单、顺序或数量", () => {
  expect(home, 'const timeline=["signup","demo"]', "demo");
  expect(service, 'const plan=[{id:"signup",label:"报名"},{id:"demo",label:"展示"}]', "signup");
  const list = '[{id:"signup",label:"报名",goal:"逛展"},{id:"demo",label:"演示",goal:"回顾"}]';
  expect(app, "const flow: EventPhase[] = " + list, "demo");
  expect(feature, "const renamed = " + list, "signup");
  expect(feature, "const flow = " + list + " satisfies readonly EventPhase[]", "signup");
  expect(service, "const plan={phases:z.tuple([phase,phase,phase,phase,phase])}", "5");
  expect(home, "type EventPlan = {phases: [EventPhase, EventPhase, EventPhase]}", "3");
  expect(site, "if (step.index === 3) open()", "3");
  expect(service, 'const item = event.phases.find(p => p.id === "signup")', "signup");
  expect(home, 'const item = timeline.find(({ id: key }) => key === "demo")', "demo");
});

test("沿迭代来源、数组类型和索引识别步骤编号，读取首项本身可以", () => {
  expect(home, 'for (const p of event.phases) { if (p.id === "signup") show() }', "signup");
  expect(
    service,
    'function first(flow: EventPhase[]) { return flow.some(p => p.id === "demo") }',
    "demo",
  );
  expect(app, 'if (phases[0].id === "signup") show()', "signup");
  expect(app, 'if (kinds.some(kind => kind === "sundial")) show()', "sundial");
  expect(
    site,
    'const ordered = event.phases; for (const {id: key} of ordered) if (key === "demo") show()',
    "demo",
  );
  expect(feature, 'const first = event.phases[0]; if (first?.id === "signup") draw()', "signup");
  expect(
    feature,
    'function open(plan: readonly EventPhase[]) { const flow = plan; return flow.find(({id}) => id === "demo") }',
    "demo",
  );
  assert.deepEqual(
    violations({
      [home]: "const first = phases[0]; if (first) show(first.id)",
      [app]: "if (event.phases[0]?.id === selected) show()",
      [site]: 'for (const p of customers) { if (p.id === "signup") show() }',
      [service]: 'function first(flow: Customer[]) { return flow.some(p => p.id === "demo") }',
      [feature]: 'if (form.steps[0].id === "signup" || customers[0].id === "demo") show()',
    }),
    [],
  );
});

test("普通用户编号、非活动元组和表单导航继续可用", () => {
  assert.deepEqual(
    violations({
      [home]:
        'if (customer.id === "signup") show(); const data = customers.some(p => p.id === "demo")',
      [service]: 'const point=z.tuple([x,y,z]); const customers=[{id:"signup"},{id:"demo"}]',
      [site]: 'function ok(x: EventPhase) { return x.period === "after" }',
      [app]: "function back({ interview: { step } }: Props) { return step.index > 1 }",
      [feature]:
        "function move(step: RegistrationStep) { return step.index === 3 || form.step === 2 }",
      "packages/features/event/src/walk.ts":
        "function move({step}: View) { const {index, advance} = step; return index === 1 && advance() }",
    }),
    [],
  );
});

test("模块只能自行处理本名，只有声明对应目录有资格", () => {
  const self = 'if (item.kind === "sundial") draw();';
  assert.deepEqual(violations({ [moduleFile("sundial")]: self }), []);
  expect(moduleFile("sundial"), 'if (other.kind === "team") draw();', "team");
  expect(moduleFile("sundial"), 'const names = ["sundial","team"];', "team");
  expect("apps/site/src/modules/sundial/index.ts", self, "sundial");
  expect("packages/features/activities/src/modules/sundial-adapter/index.ts", self, "sundial");
  expect("apps/api/src/home/modules/sundial/index.ts", 'if (phase.id === "team") draw()', "team");
});

test("文字、普通数据、另一个领域的类型和作用域同名不会引发误判", () => {
  const valid = {
    [app]: 'const a = "album"; function render(a: string) { return item.kind === a }',
    [site]: '<span title="team">schedule</span>;',
    [home]: 'const row = { album, schedule }; const tag = event.phase.period === "after";',
    [service]: 'function ok(n: NotificationTarget) { return n.kind === "schedule"; }',
    [feature]:
      'function ok(card: DiscoveryActivityCard) {return card.kind === "team" && route.via === "team";}',
    "packages/blocks/src/adapter.ts":
      'type LabLens = "casual" | "academic"; const one = lens === "casual";',
  };
  assert.deepEqual(violations(valid), []);
  expect(service, 'function ok(n: NotificationTarget) { return n.kind === "sundial"; }', "sundial");
  expect(feature, 'type LabLens = "casual" | "trek"', "trek");
  assert.deepEqual(
    violations({
      [home]: "const routes = {service, album, team}; const route = { team: data.team };",
      [app]: 'const query = new URLSearchParams(); query.set("team", teamId);',
    }),
    [],
  );
});

function repeated(prefix) {
  return (
    "function " +
    prefix +
    "(input) {\n" +
    Array.from(
      { length: 9 },
      (_, index) =>
        "if (input.valid(" +
        index +
        ")) { const " +
        prefix +
        index +
        " = input.read(" +
        index +
        "); save(" +
        prefix +
        index +
        "); }",
    ).join("\n") +
    "\n}"
  );
}

test("跨说明复制大段行为即使改局部名字也失败，同一说明和纯类型不受影响", () => {
  const first = moduleFile("team");
  const second = moduleFile("sundial");
  const repeatedCode = { [first]: repeated("first"), [second]: repeated("second") };
  const rows = violations(repeatedCode);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reason, "扩展逻辑重复");
  assert.ok(rows[0].detail.startsWith(first + ":"));
  const same = { [first]: repeated("first"), [first.replace("index", "next")]: repeated("second") };
  assert.deepEqual(violations(same), []);
  const types = "type Shape = {" + "x: (a: string) => string; ".repeat(50) + "}";
  assert.deepEqual(violations({ [first]: types, [second]: types }), []);
});

test("历史机械口径单行和路径去重，候选和真实拦截独立", () => {
  const recorder = baseline();
  feed(recorder, {
    [home]: 'if (row.kind === "team" || row.kind === "board") draw()',
    [app]: 'if (kind === "casual") render()',
    [feature]: 'if (requested !== "album") hide()',
    [service]: 'const known = ["schedule", "team"]',
  });
  const summary = recorder.summary(true);
  assert.equal(summary.原七板块.行数, 1);
  assert.equal(summary.原两项.合计, 2);
  assert.equal(summary.历史合计.合计, 3);
  assert.deepEqual(summary.另增候选.文件, [service]);
});
