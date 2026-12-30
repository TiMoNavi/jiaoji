import { expect, it } from "vitest";
import { ACTIVITY_BLOCKS } from "@jiaoji/schema";
import { acceptsUpdates, openingNotice } from "../src/update-notice";

const now = new Date("2026-12-30T09:00:00Z");
const definition = { ...ACTIVITY_BLOCKS[0]!, notifications: ["activity_update"] };
const sample = {
  open: true,
  kind: definition.kind,
  kindVersion: definition.version,
  config: { notify: true },
};

it("通知跟随声明、设置和版本，板块停用或越过时间范围后失效", () => {
  expect(acceptsUpdates(sample, now, definition)).toBe(true);
  expect(acceptsUpdates(sample, now, { ...definition, notifications: [] })).toBe(false);
  expect(acceptsUpdates({ ...sample, open: false }, now, definition)).toBe(false);
  expect(acceptsUpdates({ ...sample, kindVersion: 0 }, now, definition)).toBe(false);
  for (const config of [
    {},
    { notify: false },
    { notify: true, opens_at: "2026-12-31T11:00:00Z" },
    { notify: true, closes_at: now.toISOString() },
    { notify: true, closes_at: "错误" },
  ]) {
    expect(acceptsUpdates({ ...sample, config }, now, definition)).toBe(false);
  }
  expect(openingNotice({ open: true }, sample, new Map(), now)).toBeUndefined();
});
