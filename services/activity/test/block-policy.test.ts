import { it, expect } from "vitest";
import { initialOpening, publicSettings } from "../src/service/block-policy";
it("原有板块兼容旧开关，新增引擎必须单独确认开放", () => {
  expect(initialOpening("native")).toBe(true);
  expect(initialOpening("native", false)).toBe(false);
  for (const kind of ["records", "external", "automation"] as const) {
    expect(initialOpening(kind)).toBe(false);
    expect(initialOpening(kind, true)).toBe(false);
  }
});
it("不依赖说明主动将管理字段标成私密", () => {
  const safe = { icon: "M1 2H4", opens_at: "2026-12-30T09:00:00.000Z", closes_at: null };
  expect(
    publicSettings({
      ...safe,
      questions: [{}],
      options: ["A", "B"],
      image: "图",
      body: "内部",
      notify: true,
      custom: "其他",
    }),
  ).toEqual(safe);
  expect(publicSettings({ icon: "<svg>", opens_at: {}, closes_at: "备注" })).toEqual({});
});
