import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  MemberHome,
  MyEvents,
  OwnNeeds,
  PlanetPeople,
  planetPath,
  ProfileFirstStep,
} from "@jiaoji/schema";
import { reusableAnswers, reusablePath } from "../fixtures.mjs";
import { fixtureFor, origin } from "./backend.mjs";
import { reviewPage, shot } from "./capture.mjs";
import { eventFor } from "./events.mjs";

export const ownNeedsPath = (id) => `/api/match/events/${id}/needs`;
export const homePath = (id) => `/api/events/${id}/home`;
export const findPath = (id) => `/find?event=${id}`;
export const oldActivityPath = (id) => findPath(id) + "&mode=activity";

function firstStep(sample) {
  const owner = sample.member["/api/me"];
  const draft = sample.member["/api/me/profile/draft"];
  // 首次进入只显示引导和可选资料入口，不生成任何访谈记录。
  return ProfileFirstStep.parse({
    state: "empty",
    next: "materials",
    draft_version: draft.draft_version,
    prompt: "先交一份简历、作品或本人提供的链接，也可以跳过，直接从小经历聊起。",
    display_name: owner.display_name,
    material_ids: null,
    materials: [],
    materials_unavailable: false,
    interest: null,
    offer: null,
    evidence: [],
  });
}

export async function example(index) {
  const event = await eventFor(index);
  const sample = fixtureFor(event, "simple");
  const { home } = event;
  const id = home.event_id;
  const data = sample.member;
  if (index < 2) {
    assert.equal(home.assistants.people, false, "未发布时不能找人或看人");
    // 兼容新增本场开关前的首页样例。未发布者能问活动，不能找人或看人。
    home.assistants.people_enabled ??= true;
    assert.equal(home.assistants.people_enabled, true);
    assert.equal(home.recommend.state, "locked");
    assert.equal(data["/api/me"].profile_published_at, null);
  }
  if (index === 0) {
    data["/api/me/profile/first-step"] = firstStep(sample);
    data[ownNeedsPath(id)] = OwnNeeds.parse({
      default_visibility: home.template_id === "forum" ? "recommendation_only" : "members",
      writable: !home.ended,
      items: [],
    });
    data["/api/me/onboarding"] = { profile: null, updated_at: null };
    data["/api/me/contact-qrs"] = { wechat: false, social: false };
  }
  return {
    data,
    id,
    home,
    access: "",
    calls: [],
    expected: [],
    index,
    errors: [],
    planets: new Map(),
  };
}

// 只在指定活动授权一个虚构成员。未指定的名单保持隐藏，不能凭别场推荐号复核。
export function allowMember(state, eventId, name) {
  state.planets.set(eventId, { id: randomUUID(), display_name: name });
}

function roster(state, eventId, url) {
  const home = state.data[homePath(eventId)];
  assert(
    state.data["/api/events"].joined.some((row) => row.id === eventId && row.state === "active"),
  );
  assert(home && !home.ended && home.event_id === eventId && home.assistants?.people);
  assert(home.profile.state === "published" && home.recommend.state === "available");
  const member = state.planets.get(eventId);
  if (url.search) {
    assert(member?.recommendation_id);
    assert.equal(url.search, "?review=" + member.recommendation_id);
  } else if (member) {
    member.recommendation_id ??= randomUUID();
  }
  return {
    json: PlanetPeople.parse({
      event_id: eventId,
      visible: !!member,
      paused: false,
      items: member ? [member] : [],
    }),
  };
}

export async function addSecond(state) {
  const event = await eventFor(2, true);
  const second = fixtureFor(event, "simple").member;
  const events = state.data["/api/events"];
  state.data["/api/events"] = MyEvents.parse({
    ...events,
    joined: [...events.joined, ...second["/api/events"].joined],
  });
  const id = event.home.event_id;
  assert.notEqual(id, state.id);
  state.data[homePath(id)] = event.home;
  return event.home;
}

export function noAdmission(state) {
  const joined = state.data["/api/events"].joined.map((row) =>
    row.id === state.id ? { ...row, state: "pending" } : row,
  );
  state.data["/api/events"] = MyEvents.parse({ joined, organized: [] });
  delete state.data[homePath(state.id)];
}

export function teamOpening(state) {
  const slot = state.home.slots.find((item) => item.kind === "team");
  assert.equal(slot.activity?.kind, "team");
  assert(["available", "completed"].includes(slot.status));
  Object.assign(slot.activity, { joined: true, can_find_teammates: true, remaining: 1 });
  MemberHome.parse(state.home);
}

export async function denyHistory(state, purpose) {
  const owner = state.data["/api/me"].id;
  const id = randomUUID();
  state.access = `/api/conversations/${id}/access`;
  await state.page.addInitScript(({ key, id }) => localStorage.setItem(key, id), {
    key: `jiaoji-assistant:${owner}:${state.id}:${purpose}`,
    id,
  });
}

const reads = new Set([
  "/api/account/me",
  "/api/events",
  "/api/me",
  "/api/me/profile/draft",
  "/api/me/profile/first-step",
  "/api/account/consents",
  "/api/me/onboarding",
  "/api/me/contacts",
  "/api/me/contact-qrs",
  "/api/contacts/inbox",
]);

// 仅允许获取已声明的页面数据，任何提交、模型入口和对话流都必须在浏览器内拦截并报错。
export function responseFor(state, url, method) {
  assert.equal(url.origin, origin);
  assert.equal(method, "GET", "脚本不提交消息或更改资料");
  const path = url.pathname;
  state.calls.push(path + url.search);
  const eventId = state.selected ?? state.id;
  if (path === "/api" + planetPath(eventId)) return roster(state, eventId, url);
  if (path === "/api" + reusablePath(eventId)) {
    assert(state.index === 0 && !url.search);
    const json = reusableAnswers(state.data, path.slice(4), "/api");
    assert(json, "仅核对本人已加入的本场报名资料");
    return { json };
  }
  if (state.access && path === state.access) {
    state.expected.push({ address: url.href, status: 403 });
    return { status: 403, json: { error: { code: "forbidden", message: "本场旧会话已不可查看" } } };
  }
  assert(
    reads.has(path) ||
      path === ownNeedsPath(state.selected ?? state.id) ||
      /^\/api\/events\/[a-f0-9-]+\/home$/u.test(path),
    "不允许读取其他接口 " + path,
  );
  assert(Object.hasOwn(state.data, path), "缺少本机样例 " + path);
  if (path === "/api/me/profile/first-step" || url.search) {
    assert(path === "/api/me/profile/first-step" || path === "/api/me/profile/draft");
    assert.equal(url.search, "?event_id=" + (state.selected ?? state.id), "仅核对选中的本场画像");
  }
  return { json: state.data[path] };
}

function expectedDenial(state, message) {
  if (message.type() !== "error" || !/^Failed to load resource: /.test(message.text())) return;
  const expected = state.expected.find(
    (item) =>
      !item.seen &&
      message.location().url === item.address &&
      message.text().includes(String(item.status)),
  );
  if (!expected) return;
  const index = state.errors.indexOf("控制台错误 " + message.text().slice(0, 120));
  if (index < 0) return;
  state.errors.splice(index, 1);
  expected.seen = true;
}

async function routeData(state, route) {
  try {
    const request = route.request();
    const result = responseFor(state, new URL(request.url()), request.method());
    await route.fulfill({ ...result, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (!state.closed) state.failure ??= error;
    await route.abort();
  }
}

export async function exercise(scope, index, run) {
  const sample = await example(index);
  const actor = await reviewPage(scope.browser, scope.viewport, {
    when: sample.home.as_of,
    signed: true,
  });
  const state = { ...scope, ...sample, ...actor };
  const { page, errors } = state;
  page.on("console", (message) => expectedDenial(state, message));
  await page.route("**/api/**", (route) => routeData(state, route));
  try {
    await run(state);
    assert(state.calls.includes("/api/events"));
    assert(!state.calls.some((path) => /\/(turns|stream)(?:\?|$)/.test(path)));
    if (state.failure) throw state.failure;
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(
      "对话入口走查未通过",
      scope.viewport.width,
      run.name,
      new URL(page.url()).pathname,
    );
    throw state.failure ?? error;
  } finally {
    state.closed = true;
    await page.close();
  }
}

function settled() {
  const zones = document.querySelectorAll(".tp-msg,.tp-stream,.tp-dock,.iv-sheet");
  return Array.from(zones).every((node) => Number(getComputedStyle(node).opacity) >= 0.99);
}

export async function record(state, key, title, role = "已入场的虚构成员") {
  const { page, folder, records } = state;
  const url = new URL(page.url());
  assert.equal(url.origin, origin);
  assert(["/find", "/chat"].includes(url.pathname));
  assert(!records.some((item) => item.id === "ask-" + key));
  await page.waitForFunction(settled);
  const text = await page.locator("body").innerText();
  assert(
    !/(?:127\.0\.0\.1|localhost|[a-z]:\\|\bamber\b|不应出现在)/i.test(text),
    "出现了非展示内容",
  );
  if (state.failure) throw state.failure;
  assert.deepEqual(state.errors, []);
  const id = "ask-" + key;
  const path = url.pathname + url.search;
  const images = [await shot(page, folder, id)];
  records.push({ id, path, title, role, images });
}
