import { randomUUID } from "node:crypto";
import { vi, it, expect, afterEach } from "vitest";
import type { NotificationItem, NotificationTarget } from "@jiaoji/schema";
import { panelPath } from "../src/member/navigation";
import { actOnNotification } from "../src/member/news/requests";

vi.mock(import("@jiaoji/schema"), async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    findBlock: (key: string) => {
      const block = original.findBlock(key);
      return key === "team" && block ? { ...block, notifications: ["activity_update"] } : block;
    },
  };
});

const event_id = randomUUID();
const activity = randomUUID();
const notice: NotificationTarget = {
  event_id,
  kind: "activity_update",
  version: 2,
  target_id: activity,
};
const item: NotificationItem = {
  id: randomUUID(),
  kind: notice.kind,
  title: "看新内容",
  occurred_at: new Date().toISOString(),
  read_at: null,
};
const action = { item, mode: "open" } as const;

function slot(id: string, status = "available", kind = "team") {
  return {
    kind,
    label: "周末同行",
    detail: "集合",
    instance_id: id,
    status,
    focus: false,
    activity: { kind, title: "周末同行", status, actions: ["view"], activity_id: id },
  };
}

function open(slots: unknown[], id = event_id) {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ status: "available", target: notice }))
    .mockResolvedValueOnce(Response.json({ event_id: id, slots, other: "未用字段" }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  return actOnNotification(event_id, action, new AbortController().signal);
}
afterEach(() => vi.unstubAllGlobals());

it("同类多实例的开放通知只转向服务端核过的原编号", async () => {
  const result = await open([slot(randomUUID()), slot(activity)]);
  expect(result).toMatchObject({
    destination: "team",
    notice,
    mark: true,
    confirmed: { event_id, slots: [{}, { instance_id: activity }] },
  });
  expect(result.confirmed).not.toHaveProperty("other");
  const path = panelPath("https://example.test/now?target=stale&poster=1", "team", notice);
  const url = new URL(path, "https://example.test");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    activity,
    notice: notice.kind,
    notice_event: event_id,
    notice_version: "2",
  });
});
it("跨场、已关闭、原编号消失和未声明更新的来源均不代选", async () => {
  const second = slot(randomUUID());
  for (const row of [
    [second],
    [slot(activity, "closed"), second],
    [slot(activity, "available", "tasks")],
  ]) {
    expect(await open(row)).not.toHaveProperty("destination");
  }
  expect(await open([slot(activity)], randomUUID())).not.toHaveProperty("destination");
});
