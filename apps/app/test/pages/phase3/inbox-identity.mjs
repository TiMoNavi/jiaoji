// node --import tsx apps/app/test/pages/phase3/inbox-identity.mjs [390|1440|both]
// 仅需本机前端。两个真实页面共享一个隔离上下文，所有接口由虚构样例响应，不写截图或影片。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { origin } from "./backend.mjs";
import { viewports } from "./capture.mjs";
import { localOnly } from "./local-only.mjs";
import { inbox } from "./inbox-access.mjs";
import { accountPath, identityScene, logoutPath, routeScene } from "./inbox-identity-data.mjs";

const button = (root, name) => root.getByRole("button", { name, exact: true });
const exact = (root, text) => root.getByText(text, { exact: true });
const list = (page) => page.locator('.mail-list[aria-busy="false"]');

// 在页面代码之前监听真实浏览器事件，只在本标签保留计数和异常标记，跨整页刷新继续检查。
function watchIdentity({ first, second }) {
  if (window !== window.top || location.pathname !== "/inbox") return;
  const count = (key) => Number(sessionStorage.getItem("walk-" + key));
  const mark = (key) => sessionStorage.setItem("walk-" + key, String(count(key) + 1));
  mark("inbox");
  const original = count("inbox") === 1;
  window.addEventListener("storage", (event) => {
    if (event.key !== "jiaoji-account-logout") return;
    const native =
      event.isTrusted &&
      event.storageArea === localStorage &&
      new URL(event.url).pathname === "/me" &&
      event.oldValue === null &&
      /^\d+$/.test(event.newValue);
    mark(native ? "logout" : "invalid");
  });
  const observer = new MutationObserver(() => {
    const has = (selector, value) =>
      Array.from(document.querySelectorAll(selector)).some((node) =>
        node.textContent.includes(value),
      );
    const heading = (label) =>
      has(".mail-scope strong", label.title) || has(".tp-side-me b", label.name);
    const content = (label) =>
      has(".mail-note", label.message) || has(".mail-card h2", label.sender);
    if (
      (content(second) && (original || heading(first))) ||
      (content(first) && (!original || heading(second)))
    )
      mark("mixed");
  });
  observer.observe(document, { childList: true, characterData: true, subtree: true });
}

async function assertSignals(page, loads, signals) {
  const counts = await page.evaluate(() => {
    const read = (key) => Number(sessionStorage.getItem("walk-" + key));
    return [
      read("inbox"),
      read("logout"),
      read("invalid"),
      read("mixed"),
      Number(localStorage.getItem("jiaoji-account-logout") !== null),
    ];
  });
  assert.deepEqual(counts, [loads, signals, 0, 0, signals], "页面刷新、退出通知或账号归属不符");
}

async function assertInbox(page, current, other) {
  const { title, sender, message } = current.labels;
  const ready = list(page);
  await exact(ready.locator(".mail-scope"), title).waitFor();
  await exact(ready.locator(".mail-card"), sender).waitFor();
  await exact(ready.locator(".mail-card"), message).waitFor();
  assert.equal(await ready.locator(".mail-card").count(), 1);
  const text = await page.locator("body").innerText();
  for (const value of Object.values(other.labels))
    assert(!text.includes(value), "旧身份或申请仍在页面");
}

async function openSettings(page, account) {
  const url = origin + "/me#account";
  if (page.url() === url) await page.reload();
  else await page.goto(url);
  const main = page.locator("main.mp");
  await main.getByRole("heading", { name: "账号设置", exact: true }).waitFor();
  await exact(main.locator(".mp-row"), account.labels.name).waitFor();
  await button(main, "退出登录").waitFor();
}

// 暂停这一页的下一次身份读取，检查数据到达而身份尚未核准的瞬间。
async function duringVerification(page, action, inspect) {
  const path = origin + accountPath;
  let resume;
  const waiting = new Promise((resolve) => {
    resume = resolve;
  });
  await page.route(
    path,
    async (route) => {
      await waiting;
      await route.fallback();
    },
    { times: 1 },
  );
  try {
    await Promise.all([page.waitForRequest(path), action()]);
    await inspect();
  } finally {
    resume();
  }
}

async function retainSupplement(page) {
  const tabs = page.locator(".mail-tabs");
  await button(tabs, "发出的").click();
  await button(list(page), "补一句").click();
  const edit = page.getByRole("textbox", { name: "补充留言" });
  const draft = "还想讨论下周试走的时间。";
  await edit.fill(draft);
  // 自动化浏览器可能让两个标签都保持窗口焦点。只模拟并排窗口的失焦和复焦，不合成 storage。
  const focus = () =>
    page.evaluate(() => {
      if (document.hidden) throw new Error("收件箱不在前台");
      window.dispatchEvent(new FocusEvent("blur"));
      window.dispatchEvent(new FocusEvent("focus"));
    });
  await duringVerification(page, focus, async () => {
    const checking = page.locator(".mail-list[data-checking]");
    await checking.waitFor({ state: "attached" });
    assert(await checking.isHidden(), "身份核对中仍显示旧内容");
    assert.equal(await checking.locator("textarea").count(), 1);
  });
  await edit.waitFor();
  assert((await edit.inputValue()) === draft, "同一账号复焦时丢失补句");
  await tabs.getByRole("button", { name: /收到的/ }).click();
}

async function switchAccount(page, scene) {
  scene.current = scene.second;
  const refresh = () =>
    Promise.all([
      page.waitForResponse((res) => res.url() === origin + inbox && res.ok()),
      button(page, "刷新收件箱").click(),
    ]);
  await duringVerification(page, refresh, async () => {
    await page.locator('.mail-list[aria-busy="true"]').waitFor();
    assert.equal(await page.locator(".mail-card").count(), 0);
    await assertSignals(page, 1, 0);
  });
  await assertInbox(page, scene.second, scene.first);
  await assertSignals(page, 2, 0);
}

async function logoutFails(settings, page, scene) {
  const dialog = settings.getByRole("dialog", { name: "退出登录失败" });
  for (const status of [503, 200]) {
    const submit =
      status === 503 ? button(settings.locator("main.mp"), "退出登录") : button(dialog, "重试退出");
    await Promise.all([
      settings.waitForResponse(
        (response) => response.url() === origin + logoutPath && response.status() === status,
      ),
      submit.click(),
    ]);
    await dialog.getByRole("alert").waitFor();
    assert(settings.url() === origin + "/me#account");
    assert(scene.current === scene.second);
    await assertInbox(page, scene.second, scene.first);
    await assertSignals(page, 2, 0);
  }
}

async function logoutSucceeds(settings, page, scene) {
  const dialog = settings.getByRole("dialog", { name: "退出登录失败" });
  await Promise.all([
    settings.waitForResponse((res) => res.url() === origin + logoutPath && res.status() === 204),
    settings.waitForURL(origin + "/"),
    page.waitForResponse((res) => res.url() === origin + accountPath && res.status() === 401),
    page.waitForURL(
      (url) => url.pathname === "/login" && url.searchParams.get("return_to") === "/inbox",
    ),
    button(dialog, "重试退出").click(),
  ]);
  assert.deepEqual(scene.logouts, [503, 200, 204]);
  assert(scene.current === null);
  await assertSignals(page, 3, 1);
  assert.equal(
    await page.locator(".mail-card,.mail-note,.mail-scope,.jj-friend-channels").count(),
    0,
  );
}

async function openPage(context, scene, role) {
  const page = await context.newPage();
  page.on("pageerror", () => scene.errors.push("页面异常"));
  await localOnly(page, scene.errors);
  await routeScene(page, scene, role);
  return page;
}

async function inspect(browser, viewport) {
  const scene = await identityScene();
  const context = await browser.newContext({
    viewport,
    hasTouch: viewport.width === 390,
    isMobile: viewport.width === 390,
    serviceWorkers: "block",
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    reducedMotion: "reduce",
  });
  context.setDefaultTimeout(15000);
  context.setDefaultNavigationTimeout(90000);
  try {
    const settings = await openPage(context, scene, "settings");
    await openSettings(settings, scene.first);
    const page = await openPage(context, scene, "inbox");
    const { first, second } = scene;
    await page.addInitScript(watchIdentity, { first: first.labels, second: second.labels });
    await page.goto(origin + "/inbox?event_id=" + scene.eventId);
    await assertInbox(page, first, second);
    await retainSupplement(page);
    await assertInbox(page, first, second);
    await assertSignals(page, 1, 0);
    await switchAccount(page, scene);
    await openSettings(settings, second);
    await logoutFails(settings, page, scene);
    await logoutSucceeds(settings, page, scene);
    assert.equal(scene.errors.length, 0, "账号走查存在页面异常或未登记的请求");
    console.info(
      "收件箱跨页核对通过",
      viewport.width,
      "复焦保留补句、换号、两次退出失败、正式退出通知",
    );
  } finally {
    await context.close();
  }
}

const width = process.argv[2] ?? "both";
assert(["390", "1440", "both"].includes(width));
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost"],
});
try {
  for (const viewport of viewports)
    if (width === "both" || String(viewport.width) === width) await inspect(browser, viewport);
} catch (error) {
  const where = error.stack?.match(/inbox-identity(?:-data)?\.mjs:\d+:\d+/)?.[0];
  console.error("收件箱跨页走查未通过", error.name, where ?? "");
  process.exitCode = 1;
} finally {
  await browser.close();
}
