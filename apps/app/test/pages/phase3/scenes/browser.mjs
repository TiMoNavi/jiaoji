import assert from "node:assert/strict";
import { fixtureCookie, origin, localOrigin } from "../backend.mjs";
import { ready, checkLayout, reviewPage } from "../capture.mjs";
import { recordFlow } from "../movie.mjs";
import { getPageData, manageUrl, site } from "./stage.mjs";

export const button = (scope, name) => scope.getByRole("button", { name, exact: true });
export const link = (scope, name) => scope.getByRole("link", { name, exact: true });

// 时长只控制观众阅读的停顿。每一步仍须通过产品界面和请求状态判断成功。
export async function pause(page, delay = 1450) {
  await ready(page);
  await checkLayout(page);
  const text = await page.locator("body").innerText();
  assert(!/(?:127\.0\.0\.1|localhost|[a-z]:\\)/i.test(text), "请勿录入本机地址");
  await page.waitForTimeout(delay);
}

export async function show(page, target, delay = 1450, block = "center") {
  await target.waitFor();
  await target.evaluate((node, block) => node.scrollIntoView({ block, behavior: "smooth" }), block);
  await page.waitForFunction(
    (node) => {
      const box = node.getBoundingClientRect();
      return box.top < window.innerHeight - 30 && box.bottom > 30;
    },
    await target.elementHandle(),
  );
  await page.waitForTimeout(380);
  await pause(page, delay);
}

export async function click(target) {
  await target.click({ delay: 110 });
}

export async function manage(page, hash = "") {
  if (page.url().split("#")[0] === manageUrl) await page.reload();
  if (page.url() !== manageUrl + hash) await page.goto(manageUrl + hash);
  await page.locator(".org-poster").waitFor();
  await page.locator("#event-timeline .org-timeline").waitFor();
  await page.locator("#event-members .ap-members").waitFor();
  await ready(page);
}

// 只保留 Next 路由协商的请求头，避免把局部导航误回放成整页重载。
function navigationHeaders(request) {
  const source = request.headers();
  const keys = [
    "rsc",
    "next-router-state-tree",
    "next-router-prefetch",
    "next-router-segment-prefetch",
    "next-url",
    "next-hmr-refresh",
    "x-nextjs-html-request-id",
    "x-nextjs-request-id",
  ];
  return Object.fromEntries(keys.filter((key) => source[key]).map((key) => [key, source[key]]));
}

async function product(page, route, url) {
  const target = localOrigin + url.pathname + url.search;
  // 示例域名和本机不共用 Cookie。服务端首屏只转发测试会话，页面跳转仍按原角色取数。
  const cookies = await page.context().cookies(origin);
  const active = cookies.some(
    (item) => item.name === fixtureCookie.name && item.value === fixtureCookie.value,
  );
  const cookie = active ? fixtureCookie.name + "=" + fixtureCookie.value : "";
  const response = await route.fetch({
    url: target,
    headers: { ...navigationHeaders(route.request()), cookie },
    maxRedirects: 0,
    timeout: 60000,
  });
  assert(
    response.ok() || response.status() === 304,
    "本机页面未就绪 " + url.pathname + " " + response.status(),
  );
  try {
    return await route.fulfill({ response });
  } finally {
    await response.dispose();
  }
}

async function handle(state, role, page, route) {
  const request = route.request();
  const url = new URL(request.url());
  assert.equal(url.origin, site);
  if (!url.pathname.startsWith("/api/")) {
    assert(!/^\/(dev|mock-media|preview-assets)(\/|$)/.test(url.pathname));
    if (state.recordedAI !== true) assert(!/^\/(chat|find)(\/|$)/.test(url.pathname));
    return product(page, route, url);
  }
  const path = url.pathname.slice(4);
  const method = request.method();
  const format = request.headers()["content-type"] ?? "";
  const raw = /^(?:multipart\/|image\/|application\/octet-stream)/i.test(format);
  const body = !raw && request.postData() ? request.postDataJSON() : undefined;
  const call = { role, method, path };
  state.calls.push(call);
  const response = await state.respond({ ...call, url, body, page, request });
  if (response) return route.fulfill(response);
  const json = method === "GET" ? getPageData(state, role, path) : undefined;
  assert.notEqual(json, undefined, "没有登记示例接口 " + [role, method, path].join(" "));
  return route.fulfill({ json });
}

// 只固定虚构活动日期。模拟全套时钟会把上个文档的运行时间带到新页面，
// 使 Web Animations 的起点晚于 document.timeline，人物和回复要等十多秒才出现。
function fixCalendar(page, when) {
  return page.addInitScript((date) => {
    const NativeDate = Date;
    const now = NativeDate.parse(date);
    window.Date = new Proxy(NativeDate, {
      apply: () => new NativeDate(now).toString(),
      construct: (original, args, ctor) =>
        Reflect.construct(original, args.length ? args : [now], ctor),
      get: (original, key, receiver) =>
        key === "now" ? () => now : Reflect.get(original, key, receiver),
    });
  }, when);
}

async function actor(scope, role, signed = true) {
  const { browser, viewport, state } = scope;
  const actor = await reviewPage(browser, viewport, {
    when: signed && !state.planet ? state.event.home.as_of : undefined,
    signed,
  });
  const { page, errors } = actor;
  if (signed && state.planet) await fixCalendar(page, state.event.home.as_of);
  state.actors.push(actor);
  page.on("requestfailed", (request) => {
    if (request.isNavigationRequest() && request.failure()?.errorText !== "net::ERR_ABORTED")
      errors.push("页面未能载入 " + new URL(request.url()).pathname);
  });
  page.on("console", (message) => {
    // 首次登录前，产品以这一个匿名会话的 401 决定回跳。其余页面和网络错误都保留。
    if (signed || message.type() !== "error" || message.location().url !== site + "/api/account/me")
      return;
    if (/^Failed to load resource: .*401\b/.test(message.text())) {
      const index = errors.indexOf("控制台错误 " + message.text().slice(0, 120));
      if (index !== -1) errors.splice(index, 1);
    }
  });
  await page.route(site + "/**", (route) =>
    handle(state, role, page, route).catch(async (failure) => {
      state.failure ??= failure;
      await route.abort();
    }),
  );
  return page;
}

export async function film(scope, story) {
  const { fixtures, folder, state, viewport } = scope;
  fixtures.use(state.api);
  const open = (role, signed) => actor(scope, role, signed);
  const record = (page, flow) => recordFlow(page, folder, story.name, flow);
  try {
    const result = await story.play({ state, open, record });
    if (state.failure) throw state.failure;
    assert.deepEqual(
      state.actors.flatMap((item) => item.errors),
      [],
    );
    const reads = state.api.requests;
    assert(
      reads.some((row) => row.signed && row.path.startsWith("/api/invites/")),
      "请核对主站 API_ORIGIN",
    );
    assert.deepEqual(
      reads.filter((row) => row.status >= 400),
      [],
    );
    return result;
  } catch (error) {
    console.error(
      story.name,
      viewport.width,
      state.actors.flatMap((item) => item.errors),
    );
    throw state.failure ?? error;
  } finally {
    for (const { page } of state.actors) await page.close();
  }
}
