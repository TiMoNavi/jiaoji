import { expect, test } from "vitest";
import { createCoreApp } from "../src/app";
import { eventId, memberRequest, scene, userId } from "./member-home-samples";

const urls = {
  identityUrl: "http://identity",
  activityUrl: "http://activity",
  assistantUrl: "http://assistant",
  rosterUrl: "http://roster",
  matchUrl: "http://match",
  notifyUrl: "http://notify",
  materialUrl: "http://material",
  eventUrl: "http://event",
  agentUrl: "http://agent",
  profileUrl: "http://profile",
  signupUrl: "http://signup",
  contactUrl: "http://contact",
};

function core(active: boolean) {
  const { member, event, activity, notification } = scene();
  const requests = new Map<string, unknown[]>();
  const answers: Record<string, unknown> = {
    "identity/authenticate": { user_id: userId },
    "signup/membership": { member: active ? member : null },
    "event/memberHome": { event },
    "activity/home": activity,
    "notify/summary": notification,
    "assistant/matchEnabled": { enabled: false, activity: true },
    "profile/home": { state: "empty" },
    "contact/pending": { count: 0 },
  };
  const fetch: typeof globalThis.fetch = async (url, init) => {
    const { hostname, pathname } = new URL(String(url));
    const key = pathname.slice("/internal/".length);
    if (!key.startsWith(hostname + "/") || !Object.hasOwn(answers, key))
      return new Response(null, { status: 404 });
    const input = JSON.parse(String(init?.body));
    requests.set(key, [...(requests.get(key) ?? []), input]);
    return Response.json(answers[key]);
  };
  const app = createCoreApp({ ...urls, origin: "http://localhost", fetch, token: "fixture" });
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
  expect(requests.get("notify/summary")).toEqual([memberRequest]);
});

test("未入场直接请求正式首页，拒绝且不读取内部资料", async () => {
  const { requests, visit } = core(false);
  expect((await visit()).status).toBe(404);
  expect([...requests.keys()]).toEqual(["identity/authenticate", "signup/membership"]);
});
