import assert from "node:assert/strict";
import { activityId, date, eventId, invite } from "./fixtures.mjs";

export const homePath = "/events/" + eventId + "/home";
export const activitiesPath = "/events/" + eventId + "/activities";
export const dashboard = (page) => page.locator('main.mh[data-event-id="' + eventId + '"]');
const internal = /^\/events\/[^/]+\/(?:home|activities|members|notifications|photos|posts)(?:\/|$)/;

function timed(phases) {
  const start = Date.parse(invite.info.starts_at);
  const length = Date.parse(invite.info.ends_at) - start;
  const boundary = (index) => new Date(start + (length * index) / 3).toISOString();
  return phases.map((phase, index) => ({
    ...phase,
    ...(index > 0 && { starts_at: boundary(index - 1) }),
    ...(index < 4 && { until: boundary(index) }),
  }));
}

// 保留原页面示例的时间、活动和签到详情，只给成员看自己的记录。
async function assemble(published) {
  const { tsImport } = await import("tsx/esm/api");
  const { scene, field, read } = await tsImport(
    "../../../api/test/member-home-samples.ts",
    import.meta.url,
  );
  const { event, member, sources, activity, notification } = scene();
  event.id = member.event_id = activity.event_id = eventId;
  event.info = invite.info;
  event.settings = invite.settings;
  event.announcement = invite.announcement;
  event.phases = timed(event.phases);
  event.current_phase = event.phases[1].id;
  event.next_phase_at = event.phases[1].until;
  event.as_of = activity.as_of = date;
  member.joined_at = invite.info.starts_at;
  activity.modules = [
    { ...field("checkin", "completed"), activity_id: activityId, title: "东门签到" },
  ];
  notification.unread_count = 0;
  notification.items = [];
  sources.profiles.home = async () => ({ state: published ? "published" : "empty" });
  sources.assistants.matchEnabled = async () => ({
    enabled: published,
    people_enabled: true,
    activity: true,
  });
  return read(sources, "", eventId);
}

const samples = new Map();

function addPlanet(data, id) {
  const key = "/match/events/" + id + "/planet";
  data[key] = { event_id: id, visible: false, paused: false, items: [] };
}

// 助手权限走查需要在不换账号的情况下模拟发布、收回和切场。
export function assistantHome(data, unpublished = "empty") {
  const event = data["/events"].joined[0];
  const published = Boolean(data["/me"].profile_published_at);
  const phase = { id: "making", label: "一起动手", goal: "找到能一起解决问题的人" };
  const via = published ? "talk" : "discover";
  const result = {
    event_id: event.id,
    poster: { title: event.title },
    as_of: date,
    profile: { state: published ? "published" : unpublished },
    recommend: { state: published ? "available" : "locked", via, goal: phase.goal },
    assistants: { people: published, people_enabled: true, activity: true },
    slots: [],
    phases: [phase],
    current_phase: phase.id,
    phase_gap: false,
    ended: false,
    issues: [],
  };
  data[`/events/${event.id}/home`] = result;
  if (published) addPlanet(data, event.id);
  else delete data[`/match/events/${event.id}/planet`];
  return result;
}

export async function configureMember(test, admitted, published = false) {
  if (!samples.has(published)) samples.set(published, assemble(published));
  test.data[homePath] = structuredClone(await samples.get(published));
  if (published) addPlanet(test.data, eventId);
  const source = test.data[activitiesPath].items.find((item) => item.id === activityId);
  const checkin = { ...source, data: { checked_in_at: date } };
  test.data[activitiesPath] = {
    items: [checkin],
    role: "member",
    onsite: false,
    participant: true,
  };
  test.allowed = (key, verb) => {
    if (!internal.test(key)) return true;
    return admitted() && verb === "GET" && [homePath, activitiesPath].includes(key);
  };
}

export async function entered(test) {
  const main = dashboard(test.page);
  await main.getByRole("heading", { name: invite.info.title, exact: true }).waitFor();
  await main.locator(".mh-guide").waitFor();
  const selected = main.locator('.mh-phases [aria-current="step"]');
  assert.equal((await selected.innerText()).trim(), "组队");
  const tools = await main
    .locator(".mh-slot")
    .evaluateAll((items) => items.map((item) => item.dataset.kind));
  assert.deepEqual(tools, ["checkin"], "关闭的板块不应给普通参加者显示");
  assert(test.calls.some((call) => call.key === homePath && call.verb === "GET"));
  assert.equal(await main.locator(".mh-tabs a[href^='/me?event=']").count(), 1);
  assert.equal(await main.locator('a[href^="/organizer/"]').count(), 0);
  const home = test.data[homePath];
  assert(home.assistants?.activity);
  const assistant = main.locator(".mh-profile + .mh-find");
  await assistant.getByText("活动助手", { exact: true }).waitFor();
  assert.equal(await main.locator(".mh-find.mh-locked").count(), 0);
  if (home.profile.state === "empty") {
    assert.equal(home.recommend.state, "locked");
    assert.match(await assistant.innerText(), /发布画像后还能找人和看人/);
  } else assert.equal(home.recommend.state, "available");
  return main;
}

export async function checkinDetails(test) {
  const main = dashboard(test.page);
  const start = test.calls.length;
  await main.locator('.mh-slot[data-kind="checkin"]').click();
  await main.getByRole("heading", { name: "东门签到", exact: true }).waitFor();
  assert.equal(new URL(test.page.url()).hash, "#checkin");
  await main.locator(".ac-member").getByText("已签到", { exact: true }).waitFor();
  assert.equal(await main.getByText("打开签到大屏").count(), 0);
  assert(
    test.calls.slice(start).some((item) => item.key === activitiesPath && item.verb === "GET"),
  );
}

export async function outside(test, since = 0) {
  const reads = test.calls.slice(since).filter(({ key }) => internal.test(key));
  assert.equal(reads.length, 0, "尚未入场时读取了活动内部数据");
  assert.equal(await test.page.locator(".mh,.ui-as-app").count(), 0);
  assert.equal(await test.page.getByRole("tab", { name: "现场" }).count(), 0);
}

export async function revisitCheckin(test) {
  const { page, withdrawn, calls } = test;
  const start = calls.length;
  withdrawn.add(homePath);
  // 从浏览器历史恢复时必须重问资格，不能继续留着旧的签到明细。
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
  );
  const warning = page.getByRole("alert").filter({ hasText: "暂时打不开活动主页" });
  await warning.waitFor();
  assert.equal(await dashboard(page).count(), 0);
  assert.equal(await page.getByText("东门签到", { exact: true }).count(), 0);
  assert(!calls.slice(start).some((call) => call.key === activitiesPath));
  withdrawn.delete(homePath);
  await warning.getByRole("button", { name: "重试", exact: true }).click();
  await dashboard(page).getByRole("heading", { name: "东门签到", exact: true }).waitFor();
  assert(calls.slice(start).filter((call) => call.key === homePath).length >= 2);
}
