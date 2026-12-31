import assert from "node:assert/strict";
import { MyEvents, PublicEvent } from "@jiaoji/schema";
import { examples, owned } from "../fixtures.mjs";
import { fixtureCookie, fixtureFor, localOrigin } from "./backend.mjs";
import { reviewPage, sequence, shot } from "./capture.mjs";

// 浏览器只看示例域名，页面和静态资源由 Playwright 转到本机，海报二维码不含本机地址。
export const site = "https://event.jiaoji.test";
export const invalid = "R4AY9Z";
const draft_id = "012b7344-e65a-47a7-84bd-d510776cde7d";
const invite = (code) => "/api/invites/" + code;
const missing = invite(invalid);
export const empty = () => ({ joined: [], organized: [] });

export function sample(event) {
  const test = fixtureFor(event);
  const code = event.visitor.code;
  test.guest["/api/auth/registration"] = { ...examples()["/auth/registration"], draft_id };
  test.guest[invite(code)] = { ...event.visitor, viewer: null };
  test.member["/api/me/onboarding"] = { profile: null, updated_at: null };
  test.member["/api/roster/lookup"] = {
    admits: true,
    event_id: event.home.event_id,
    methods: [],
    title: event.visitor.info.title,
  };
  test.member[invite(code) + "/people"] = {
    visibility: "members",
    visible: false,
    total: 0,
    items: [],
  };
  test.member["/api/events/" + event.home.event_id + "/roster/form/mine"] = {
    enabled: false,
    complete: true,
  };
  return test;
}

export function eligibility(test, state) {
  const { visitor } = test.event;
  const viewer = { role: "member", duties: [], state, event_id: null };
  test.member[invite(visitor.code)] = PublicEvent.parse({
    ...visitor,
    join_policy: "approval",
    viewer,
  });
  const row = fixtureFor(test.event).member["/api/events"].joined[0];
  test.member["/api/events"] = MyEvents.parse(
    state === "pending" ? { joined: [{ ...row, state }], organized: [] } : empty(),
  );
}

function extra(test, index, title, code, days, role, state = "active") {
  const { visitor, home } = test.event;
  const base = Date.parse(home.as_of) + days * 86400000;
  const id = "73186b6d-ddbf-473e-906a-20622da973f" + index;
  const starts_at = new Date(base - 1800000).toISOString();
  const ends_at = new Date(base + 7200000).toISOString();
  const info = { ...visitor.info, title, starts_at, ends_at, location: "河岸创作空间" };
  const status = code ? "published" : "draft";
  if (code) {
    const viewer = { role, state, duties: [], event_id: state === "active" ? id : null };
    test.member[invite(code)] = PublicEvent.parse({ ...visitor, code, info, viewer });
  } else {
    test.member["/api/events/" + id] = { ...owned, id, info, status, code };
  }
  if (state === "pending")
    test.member["/api/events/" + id + "/notifications"] = {
      unread_count: 0,
      items: [],
      next_cursor: null,
    };
  return {
    id,
    code,
    status,
    role,
    state,
    title,
    starts_at,
    ends_at,
    location: info.location,
    member_count: code ? 108 : 0,
  };
}

export function collection(test, style) {
  const list = empty();
  if (style === "single") return test.member["/api/events"];
  if (style === "multi") {
    list.joined.push(
      extra(test, 1, "城市声音散步", "SND273", 2, "member", "pending"),
      extra(test, 2, "旧物改造交换会", "RAK348", -2, "member"),
      extra(test, 3, "社区共创日", "SKY835", 0, "member"),
      extra(test, 4, "河畔星图夜", "STAR67", 5, "member"),
    );
  }
  if (style === "owner") {
    list.organized.push(
      extra(test, 5, "周末手作小集", "HAND23", 1, "organizer"),
      extra(test, 6, "一小时画一座城", null, 3, "organizer"),
    );
  }
  test.member["/api/events"] = MyEvents.parse(list);
  return test.member["/api/events"];
}

function clientReply(context, path, status, message) {
  context.expected.push({ path, status });
  const code = status === 401 ? "unauthorized" : status === 404 ? "not_found" : "internal";
  return { status, json: { error: { code, message } } };
}

export function delay(context, path) {
  let resume;
  const wait = new Promise((resolve) => {
    resume = resolve;
  });
  context.pending.set(path, wait);
  return () => {
    context.pending.delete(path);
    resume();
  };
}

function client(context, url, request) {
  const { pathname: path } = url;
  const { signed, test } = context;
  const method = request.method();
  context.calls.push({ path, method });
  if (path === "/api/auth/login") {
    assert.equal(method, "GET");
    context.login = url.searchParams.get("return_to");
    return { status: 204 };
  }
  if (path === "/api/auth/register" && method === "POST") {
    assert.deepEqual(request.postDataJSON(), {
      display_name: "小芦",
      draft_id,
      terms_version: "t1",
      privacy_version: "p1",
    });
    return clientReply(context, path, 503, "注册暂时不可用，请重试");
  }
  assert.equal(method, "GET", "未登记的操作 " + path);
  if (path === missing) return clientReply(context, path, 404, "未找到邀请");
  if (context.failures.has(path))
    return clientReply(context, path, context.failures.get(path), "暂时无法读取，请稍后重试");
  if (path === "/api/account/me" && !signed) return clientReply(context, path, 401, "请登录");
  const data = signed ? test.member : test.guest;
  assert(Object.hasOwn(data, path), "未登记的本机页面数据 " + path);
  return { json: data[path] };
}

function imageSource(url) {
  const value = url.pathname.endsWith("/_next/image") ? url.searchParams.get("url") : url.pathname;
  return value ?? "";
}

async function product(context, route, url) {
  const cookie = context.signed ? fixtureCookie.name + "=" + fixtureCookie.value : "";
  const response = await route.fetch({
    url: localOrigin + url.pathname + url.search,
    headers: { cookie, "x-forwarded-host": new URL(site).host, "x-forwarded-proto": "https" },
    maxRedirects: 0,
    timeout: 60000,
  });
  try {
    assert(response.ok() || response.status() === 304, "本机页面或资源未就绪 " + url.pathname);
    if (route.request().isNavigationRequest() && url.pathname.startsWith("/e/")) {
      const html = await response.text();
      context.localPoster = /(?:127\.0\.0\.1|localhost)(?::\d+)?\/e\//i.test(html);
    }
    await route.fulfill({ response });
  } finally {
    await response.dispose();
  }
}

async function handle(context, route) {
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname;
  assert.equal(url.origin, site);
  assert(!/^\/(dev|mock-media|preview-assets)(\/|$)/.test(path));
  const src = imageSource(url);
  if (/^\/avatars\/avatar-[1-6]\.jpg$/.test(src) || src.startsWith("/api/avatars/")) {
    context.illustrations.add(src);
    return route.fulfill({ contentType: "image/png", body: context.avatar });
  }
  if (request.resourceType() === "image") {
    assert(
      [
        "/brand.svg",
        "/intersection-login-scene.svg",
        "/avatars/default-circle.png",
        "/avatars/default-rect.png",
      ].includes(src),
      "未审阅的入口图片",
    );
  }
  if (path.startsWith("/api/")) {
    const hold = context.pending.get(path);
    if (hold) await hold;
    if (context.closed) return route.abort();
    return route.fulfill(client(context, url, request));
  }
  assert.equal(request.method(), "GET", "页面请求不符 " + path);
  return product(context, route, url);
}

function ignoreExpected(context, message) {
  if (message.type() !== "error" || !/^Failed to load resource: /.test(message.text())) return;
  const address = message.location().url;
  const item = context.expected.find(
    (x) => !x.seen && address === site + x.path && message.text().includes(String(x.status)),
  );
  if (!item) return;
  item.seen = true;
  const index = context.errors.indexOf("控制台错误 " + message.text().slice(0, 120));
  if (index !== -1) context.errors.splice(index, 1);
}

export async function record(context, key, title, selector) {
  const { page, folder, signed } = context;
  const url = new URL(page.url());
  assert.equal(url.origin, site);
  const body = await page.locator("body").innerText();
  assert(!/(?:127\.0\.0\.1|localhost|[a-z]:\\|\bamber\b)/i.test(body), "画面中有不应公开的内容");
  const contact = page.locator("[data-registration-contact]");
  if (await contact.count()) assert(!(await contact.inputValue()), "不能截图联系方式");
  if (context.failure) throw context.failure;
  if (url.pathname.startsWith("/e/") && context.localPoster) {
    context.records.push({
      path: url.pathname,
      title,
      images: [],
      reason: "海报含回环链接，只验证交互，未截图。",
    });
    return;
  }
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll(".tp-onboard .tp-step")).every(
      (node) => Number(getComputedStyle(node).opacity) >= 0.99,
    ),
  );
  const name = "entrance-" + key;
  const images = selector
    ? await sequence(page, folder, name, selector)
    : [await shot(page, folder, name)];
  context.records.push({
    path: url.pathname,
    title,
    role: signed ? "已登录的虚构用户" : "访客",
    ...(key === "home" ? { illustrations: context.illustrations.size } : {}),
    images,
  });
}

async function watchEntrance(context) {
  const { page } = context;
  page.on("console", (message) => ignoreExpected(context, message));
  await page.route(site + "/**", (route) =>
    handle(context, route).catch(async (error) => {
      if (context.closed) return;
      context.failure ??= error;
      await route.abort();
    }),
  );
}

export async function exercise(scope, test, signed, run) {
  const { browser, viewport, fixtures } = scope;
  fixtures.use(test);
  const actor = await reviewPage(browser, viewport, { signed, when: test.event.home.as_of });
  const context = {
    ...scope,
    ...actor,
    test,
    signed,
    calls: [],
    expected: [],
    illustrations: new Set(),
    failures: new Map(),
    pending: new Map(),
  };
  const { page, errors } = actor;
  const start = test.requests.length;
  await watchEntrance(context);
  try {
    await run(context);
    if (context.failure) throw context.failure;
    assert.deepEqual(errors, []);
    const failed = test.requests.slice(start).filter((item) => item.status >= 400);
    assert(
      failed.every((item) => item.status === 404 && item.path === missing && context.allowInvalid),
    );
  } catch (error) {
    console.error("入口检查未通过", run.name, viewport.width, errors.slice(0, 2));
    throw context.failure ?? error;
  } finally {
    context.closed = true;
    await page.close();
  }
}
