import { createServer } from "node:http";
import { once } from "node:events";
import { eventId, examples, invite, date, reusableAnswers } from "./fixtures.mjs";
import assert from "node:assert/strict";

export const origin = `http://127.0.0.1:${process.env.PAGE_TEST_PORT ?? "14772"}`;
assert.equal(new URL(origin).origin, origin);
assert.equal(new URL(origin).hostname, "127.0.0.1");

export const apiPort = Number(
  process.env.PAGE_TEST_API_PORT ?? (origin.endsWith(":16773") ? 16772 : 14771),
);
assert(Number.isInteger(apiPort) && apiPort > 0 && apiPort <= 65535);
assert.notEqual(origin, "http://127.0.0.1:" + apiPort);

const unavailable = { error: { code: "not_found", message: "没有这条示例记录" } };

export async function mockBackend({ anonymous = false } = {}) {
  const server = createServer((request, response) => {
    const pathname = new URL(request.url, origin).pathname;
    const found = pathname === "/api/invites/MAP234";
    response.writeHead(found ? 200 : 404, { "Content-Type": "application/json" });
    const session = request.headers.cookie?.split(/;\s*/);
    const active = session?.includes("jiaoji_session=example-active");
    const pending = session?.includes("jiaoji_session=example-pending");
    const viewer =
      active || pending
        ? {
            role: "member",
            duties: [],
            state: active ? "active" : "pending",
            event_id: active ? eventId : null,
          }
        : anonymous
          ? null
          : invite.viewer;
    response.end(JSON.stringify(found ? { ...invite, viewer } : unavailable));
  });
  server.listen(apiPort, "127.0.0.1");
  await once(server, "listening");
  return server;
}

function turn() {
  return ["先聊聊", "你做过的地图。"]
    .map(
      (delta) =>
        "event: message.delta\ndata: " + JSON.stringify({ message_id: "example", delta }) + "\n\n",
    )
    .join("");
}

function conversationAccess(route, test, key) {
  const item = test.threads.get(key.split("/")[2]);
  if (!item) return route.fulfill({ status: 404, json: unavailable });
  if (typeof item === "object") return route.fulfill({ json: item });
  return route.fulfill({
    json: {
      user_id: test.data["/account/me"].id,
      event_id: item === "profile" ? null : eventId,
      module: item,
      reviewable: true,
    },
  });
}

function rememberTurn(test, key, { module, event_id }) {
  const id = key.split("/")[2];
  if (module !== "profile") return test.threads.set(id, module);
  test.threads.set(id, {
    user_id: test.data["/account/me"].id,
    event_id: event_id ?? null,
    module,
    reviewable: true,
  });
}

function profileReply(test, request, key) {
  if (request.method() === "GET") {
    const json = reusableAnswers(test.data, key);
    if (json) return { json };
  }
  if (request.method() === "PATCH" && key === "/account/consents/match" && test.saveConsent) {
    test.saveConsent(request.postDataJSON());
    return { status: 204 };
  }
}

async function respond(route, test) {
  const req = route.request();
  const url = new URL(req.url());
  if (url.origin !== origin || url.pathname.startsWith("/mock-media/")) return route.abort();
  if (!url.pathname.startsWith("/api/")) return route.continue();
  const key = url.pathname.slice(4);
  test.calls.push({ key, query: url.search, verb: req.method(), body: req.postData() });
  if (test.allowed && !test.allowed(key, req.method())) {
    test.errors.push("当前身份不应请求 " + key);
    return route.fulfill({ status: 404, json: unavailable });
  }
  if (test.hold === key) await test.pause;
  if (key === "/auth/login")
    return route.fulfill({ contentType: "text/html", body: "<h1>本机登录</h1>" });
  if (/^\/conversations\/[^/]+\/access$/.test(key)) return conversationAccess(route, test, key);
  if (/^\/conversations\/[^/]+\/turns$/.test(key)) {
    if (test.failTurn)
      return route.fulfill({ status: 503, json: { error: { message: "模拟服务繁忙" } } });
    rememberTurn(test, key, req.postDataJSON());
    return route.fulfill({
      contentType: "text/event-stream",
      body: turn() + "event: message.done\ndata: {}\n\n",
    });
  }
  if (key === "/events" && req.method() === "POST")
    return route.fulfill({ json: test.data[`/events/${eventId}`] });
  if (test.withdrawn.has(key)) return route.fulfill({ status: 404, json: unavailable });
  if (test.faults.has(key))
    return route.fulfill({
      status: 503,
      json: { error: { code: "internal", message: "模拟服务繁忙" } },
    });
  const reply = !url.search && profileReply(test, req, key);
  if (reply) return route.fulfill(reply);
  if (key in test.data) return route.fulfill({ json: test.data[key] });
  if (!key.startsWith("/events/by-conversation/") && ![`/reports/events/${eventId}`].includes(key))
    test.missing.add(key);
  return route.fulfill({ status: 404, json: unavailable });
}

export async function setup(browser, viewport, hold) {
  const page = await browser.newPage({
    viewport,
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    reducedMotion: "reduce",
    deviceScaleFactor: 1,
    hasTouch: viewport.width < 500,
    isMobile: viewport.width < 500,
    serviceWorkers: "block",
  });
  const { promise: pause, resolve: resume } = Promise.withResolvers();
  const test = {
    page,
    hold,
    pause,
    resume,
    data: examples(),
    threads: new Map(),
    calls: [],
    faults: new Set(),
    withdrawn: new Set(),
    errors: [],
    missing: new Set(),
  };
  // 首次打开会编译整页，操作本身仍限时 12 秒。
  page.setDefaultNavigationTimeout(90000);
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => test.errors.push(e.message));
  await page.clock.setFixedTime(new Date(date));
  await page.route("**/*", (r) => respond(r, test));
  return test;
}

export async function finish(test) {
  test.resume();
  await test.page.close();
  assert.deepEqual(test.errors, []);
  assert.deepEqual([...test.missing], []);
}

/** 先看服务端发来的 HTML，再允许交互脚本接管。 */
export async function delayScripts(page) {
  const scripts = Promise.withResolvers();
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() === "script") await scripts.promise;
    return route.fallback();
  });
  return scripts.resolve;
}
