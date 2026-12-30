import { expect, it } from "vitest";
import { ACTIVITY_BLOCKS } from "@jiaoji/schema";
import { randomUUID } from "node:crypto";
import { acceptsUpdates, openingNotice, noticeBatches } from "../src/update-notice";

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

it("不限名额的场次超过五千人也能开放，每批只用原场和原版本，收件人不重复", () => {
  const row = { eventId: randomUUID(), id: randomUUID(), version: 1 };
  const ids = Array.from({ length: 5001 }, () => randomUUID());
  const batches = noticeBatches(
    row,
    { kind: "activity_update", recipients: [...ids, ids[0]!] },
    now,
  );
  const payloads = batches.map((m) => m.payload);
  expect(
    payloads.every(
      (p) =>
        p.target_id === row.id &&
        p.event_id === row.eventId &&
        p.version === 1 &&
        p.recipient_ids.length <= 8,
    ),
  ).toBe(true);
  expect(payloads.flatMap((p) => p.recipient_ids)).toEqual(ids);
});
