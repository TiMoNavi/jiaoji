import { test } from "node:test";
import assert from "node:assert/strict";
import { readBlocks } from "./catalog.mjs";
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
});
