import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { blockDefinition } from "@jiaoji/schema";
import { copySettings } from "../src/copy/configuration";
import { presetRows } from "../src/presets/definitions";
import { summarizePreset } from "../src/presets/status";
import { moduleOf } from "../src/service/states";
import { session } from "./fixtures/preset-samples";

it("分场签到按连接的日程实例展示，不带讲者或说明，关闭来源后仅管理页仍可核对", () => {
  const [board, gate] = presetRows(randomUUID(), "academic");
  const item = { ...session("冬季观测"), track: "主会场", location: "东厅", speaker: "讲者" };
  const first = { ...board!, id: randomUUID(), config: { items: [{ ...item, title: "另一场" }] } };
  const second = { ...board!, config: { items: [item] } };
  const arrival = { ...gate!, config: { item_id: item.id } };
  const rows = [first, second, arrival];
  const fields = moduleOf(arrival.kind).displayFields!;
  const label = { session_label: "主会场 · 冬季观测 · 东厅" };
  expect(fields(arrival, rows, false)).toEqual(label);
  expect(fields(arrival, [{ ...second, config: {} }], false)).toEqual({
    session_label: "尚未选择环节",
  });
  expect(fields(arrival, rows, false, new Set(["sessions"]))).toEqual({});
  expect(fields(arrival, rows, true, new Set(["sessions"]))).toEqual(label);
  expect(summarizePreset("academic", rows, true).issues).toEqual([]);
  second.config.items = [];
  expect(summarizePreset("academic", rows, true).issues).toContainEqual({
    activity_id: arrival.id,
    kind: arrival.kind,
    field: "item_id",
    message: "请重新选择日程中的环节，或先关闭签到。",
  });
});

it("复制分场不能带走原环节、开放时间或报告，原连接丢失则拒绝", () => {
  const item = session("冬季观测");
  const gate = { item_id: item.id, opens_at: item.starts_at };
  expect(copySettings("schedule", { items: [item] })).toEqual({ items: [] });
  expect(copySettings("checkin", gate, { sessions: randomUUID() })).toEqual({ item_id: null });
  expect(() => copySettings("checkin", gate)).toThrow("原活动的分场签到未连接日程");
});

it("签到和打卡分别按现场操作声明人员范围和核对号，打卡不能复用签到名单", () => {
  for (const kind of ["tasks", "checkin"] as const) {
    const query = moduleOf(kind).queries?.people;
    if (!query || !("targetsOf" in query)) throw Error("缺少现场名单声明");
    expect(blockDefinition(kind).actions[query.targetsOf]).toContain("onsite");
    expect(query.includeSelf).toBe(kind === "checkin");
    const id = randomUUID();
    const reference = query.references?.(new Map([[id, randomUUID()]]));
    if (kind === "checkin") expect(reference?.get(id)).toMatch(/^[A-F0-9]{4}-[A-F0-9]{4}$/);
    else expect(reference).toBeUndefined();
  }
});
