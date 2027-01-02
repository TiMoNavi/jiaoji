import { expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { stubEntry } from "./entry-fixture";
import { eventId, memberRequest, scene, userId } from "./member-home-samples";

const notice = { target_id: randomUUID(), version: 1 };
const incoming = { ...notice, kind: "introduction" };

function core(active: boolean) {
  const { member, event, activity, notification } = scene();
  const answers: Record<string, unknown> = {
    "identity/authenticate": { user_id: userId },
    "signup/membership": { member: active ? member : null },
    "event/memberHome": { event },
    "activity/home": activity,
    "notify/targets": { targets: [incoming] },
    "contact/availableIntroductions": { available: [notice] },
    "notify/summary": notification,
    "assistant/matchEnabled": { enabled: false, activity: true },
    "profile/home": { state: "empty" },
    "contact/pending": { count: 0 },
  };
  const { app, requests } = stubEntry(answers);
  return {
    requests,
    visit: () =>
      app.request(`/api/events/${eventId}/home?track=甲厅`, {
        headers: { cookie: "test=1" },
      }),
  };
}

test("正式装配由本人会话核实入场，未发布也能拿到完整活动首页", async () => {
  const { requests, visit } = core(true);
  const response = await visit();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toMatchObject({
    event_id: eventId,
    poster: { title: "河岸创作夜" },
    profile: { state: "empty" },
    assistants: { people: false, activity: true },
    issues: [],
  });
  expect(requests.get("assistant/matchEnabled")).toEqual([
    { ...memberRequest, include_activity: true, selected_event: true },
  ]);
  expect(requests.get("activity/home")).toEqual([{ ...memberRequest, track: "甲厅" }]);
  expect(requests.get("profile/home")).toEqual([{ user_id: userId }]);
  expect(requests.get("event/memberHome")).toEqual([memberRequest, memberRequest]);
  expect(requests.get("notify/targets")).toEqual([memberRequest]);
  expect(requests.get("contact/availableIntroductions")).toEqual([
    { ...memberRequest, targets: [notice] },
  ]);
  expect(requests.get("notify/summary")).toEqual([{ ...memberRequest, confirmed: [incoming] }]);
});

test("未入场直接请求正式首页，拒绝且不读取内部资料", async () => {
  const { requests, visit } = core(false);
  expect((await visit()).status).toBe(404);
  expect([...requests.keys()]).toEqual(["identity/authenticate", "signup/membership"]);
});
