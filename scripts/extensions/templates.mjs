import assert from "node:assert/strict";
import { inspectKey } from "./validate.mjs";

function connections(template, blocks) {
  const earlier = new Set();
  for (const item of template.initial) {
    const b = blocks.get(item.kind);
    assert(b && b.engine !== "widget", template.id + " 找不到起始板块 " + item.kind);
    for (const [slot, linked] of Object.entries(item.links ?? {})) {
      const resource = b.needs[slot];
      assert(
        earlier.has(linked) && resource && blocks.get(linked).provides.includes(resource),
        template.id + " 未知的上游 " + slot,
      );
    }
    earlier.add(b.kind);
  }
}

export function checkTemplates(templates, blocks) {
  const available = new Map(blocks.map((item) => [item.kind, item]));
  for (const item of Object.values(templates)) {
    const id = item.id;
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
        /^[a-z][a-z0-9_-]{0,30}$/.test(phase.id) && !ids.has(phase.id),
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
    connections(item, available);
  }
}
