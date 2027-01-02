import { test } from "node:test";
import assert from "node:assert/strict";
import { readBlocks, validateReports, validateWidgetLinks } from "./catalog.mjs";
import { inspectBlock, inspectKey } from "./validate.mjs";

const blocks = readBlocks();
const example = blocks.find((b) => b.kind === "lottery");

test("按目录装配原有板块，抽奖保留主办方操作及最小数据面", () => {
  const original = ["schedule", "checkin", "team", "board", "contest", "tasks", "lottery"];
  const current = blocks.filter((b) => b.engine === "native" && original.includes(b.kind));
  assert.deepEqual(
    current.map((b) => b.kind),
    original,
  );
  assert.deepEqual(example.actions, { draw: ["organizer"], void: ["organizer"] });
  assert.deepEqual(example.columns, ["奖项", "姓名"]);
  assert.deepEqual(example.recommendation, []);
  assert.deepEqual(example.needs, { attendees: "attendees", completions: "completions" });
});

test("助手只读已声明范围，敏感信息和借用其他服务的工具在装配前拒绝", () => {
  for (const read of ["contacts", "profile_draft", "registration_private", "secret"]) {
    const altered = structuredClone(example);
    altered.ai[0].read = read;
    assert.throws(() => inspectBlock(altered, altered.kind), /不允许读取/);
  }
  const changed = structuredClone(example);
  changed.ai[0].tool = "profile.get_draft";
  assert.throws(() => inspectBlock(changed, changed.kind), /其他服务/);
});

test("新说明的目录、控件、资源与角色都要检查", () => {
  for (const id of ["../outside", "constructor", "__proto__", "then"])
    assert.throws(() => inspectKey(id));
  assert.throws(() => inspectBlock({ ...example, unknown: true }, example.kind));
  assert.throws(() =>
    inspectBlock(
      { ...example, settings: [...example.settings, ...example.settings] },
      example.kind,
    ),
  );
  assert.throws(() => inspectBlock({ ...example, actions: { publish: ["anyone"] } }, example.kind));
  assert.throws(() => inspectBlock({ ...example, provides: ["contacts"] }, example.kind));
  assert.throws(
    () => inspectBlock({ ...example, notifications: ["activity_update", "phase"] }, example.kind),
    /专属通知/,
  );
});

test("导出名称不会覆盖原表、带编号的明细或汇总，不能追加同名列", () => {
  const general = { ...example, kind: "news" };
  const reportSummary = { title: "现场回顾", columns: ["人数"] };
  const summary = { ...general, title: "现场记录", reportSummary };
  assert.doesNotThrow(() => validateReports([...blocks, summary]));
  for (const title of [example.title, "报名名单", "报名表", "签到汇总", "自定义 2", " 计分"]) {
    assert.throws(() => validateReports([...blocks, { ...general, title }]), /重名/);
  }
  for (const columns of [[], ["人数", "人数"]]) {
    assert.throws(
      () => validateReports([{ ...summary, reportSummary: { ...reportSummary, columns } }]),
      /列名/,
    );
  }
});

test("小组件不能共享原编号，也不能形成依赖环", () => {
  const items = blocks.filter((b) => b.engine === "widget");
  const [a, b] = items;
  assert.doesNotThrow(() => validateWidgetLinks(items));
  for (const integration of [
    { ...a.integration, legacyId: b.integration.legacyId },
    { ...a.integration, dependsOn: a.kind },
    { ...a.integration, dependsOn: "unknown" },
    { ...a.integration, unrestricted: true },
  ])
    assert.throws(() =>
      validateWidgetLinks(items.map((row) => (row === a ? { ...a, integration } : row))),
    );
});

test("仅指定的图片来源可用于原相册，不能把任意下游当相册", () => {
  const items = blocks.filter((b) => b.engine === "widget");
  const item = items.find((b) => b.integration.photos);
  assert(item);
  const change = (props) =>
    items.map((b) => (b === item ? { ...b, integration: { ...item.integration, ...props } } : b));
  assert.throws(() => validateWidgetLinks(items.filter((b) => b !== item)));
  assert.throws(() => validateWidgetLinks(change({ dependsOn: undefined })));
  assert.throws(() => validateWidgetLinks(change({ posting: true })));
  assert.throws(() => validateWidgetLinks(change({ photos: "any" })));
});
