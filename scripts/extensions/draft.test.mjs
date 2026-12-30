import assert from "node:assert/strict";
import { test } from "node:test";
import { readSettings } from "./catalog.mjs";
import { inspectDraft } from "./draft.mjs";

test("活动回顾只在本场后台选择已核实的事实，不能混入个人输入、笔记、补问或发布操作", () => {
  const { event_recap: recap, event } = readSettings().draft;
  inspectDraft(recap);
  for (const change of [
    { host: "event" },
    { host: "automation" },
    { target: "prepare_summary" },
    { target: "publish" },
    { sources: ["idea"] },
    { sources: ["verified_facts", "idea"] },
    { questions: event.questions },
    { fields: [{ ...recap.fields[0], policy: "suggest" }] },
    { fields: [{ ...recap.fields[0], length: 501 }] },
  ])
    assert.throws(() => inspectDraft({ ...recap, ...change }));
  assert.throws(() => inspectDraft({ ...event, sources: ["idea", "verified_facts"] }));
});
