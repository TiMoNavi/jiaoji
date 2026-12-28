// node --import tsx apps/app/test/pages/phase3/inbox-identity.mjs [390|1440|both]
// 仅需本机前端。两个真实页面共享一个隔离上下文，所有接口由虚构样例响应，不写截图或影片。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { origin } from "./backend.mjs";
import { viewports } from "./capture.mjs";
import { localOnly } from "./local-only.mjs";
import { inbox } from "./inbox-access.mjs";
import {
  accountPath,
  clearedInbox,
  identityScene,
  logoutPath,
  routeScene,
} from "./inbox-identity-data.mjs";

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
    const row = document.querySelector(".mail-card[data-contact]");
    const native =
      event.isTrusted &&
      event.storageArea === localStorage &&
      new URL(event.url).pathname === "/me" &&
      event.oldValue === null &&
      /^\d+$/.test(event.newValue) &&
      row?.querySelector(".mail-note")?.textContent === second.accepted &&
      row?.querySelector(".jj-friend-channels dd")?.textContent === second.channel;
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
      has(".mail-note", label.message) ||
      has(".mail-card h2", label.sender) ||
      has(".jj-friend-channels dd", label.channel);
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

async function assertFriend(ready, { accepted, channel }) {
  const card = ready.locator(".mail-card[data-contact]");
  await card.locator("[data-message]").scrollIntoViewIfNeeded();
  const field = card.locator(".jj-friend-channels dd").first();
  await field.waitFor();
  await field.scrollIntoViewIfNeeded();
  assert(
    await field.evaluate((node, expected) => node.textContent === expected, channel),
    "好友授权与当前账号不符",
  );
  assert((await card.locator(".mail-note").textContent()) === accepted, "好友的申请记录不符");
}

async function assertInbox(page, current, other) {
  const { title, sender, message } = current.labels;
  const ready = list(page);
  await exact(ready.locator(".mail-scope"), title).waitFor();
  const pending = ready.locator(".mail-card[data-pending]");
  await exact(pending, sender).waitFor();
  await pending.locator("[data-message]").scrollIntoViewIfNeeded();
  await exact(pending, message).waitFor();
  await assertFriend(ready, current.labels);
  assert.equal(await ready.locator(".mail-card").count(), 2);
  const clean = await page.evaluate(
    (values) => !values.some((value) => document.body.textContent.includes(value)),
    Object.values(other.labels),
  );
  assert(clean, "旧身份、申请或好友渠道仍在页面");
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

// 只暂停下一次指定请求。核对完成后继续走原来的本机响应。
async function whileHeld(page, path, action, inspect) {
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
    const [request] = await Promise.all([page.waitForRequest(path), action()]);
    await inspect(request);
  } finally {
    resume();
  }
}

// 保存旧文档本身。重载请求已经发出、下一个页面还没收到时，检查申请和渠道都已从旧文档移除。
async function beforeReload(page, scene, loads, signals, action) {
  const texts = [scene.first, scene.second].flatMap(({ labels }) => [
    labels.sender,
    labels.message,
    labels.accepted,
    labels.channel,
  ]);
  const prior = await page.evaluateHandle((values) => ({ doc: document, values }), texts);
  try {
    await whileHeld(page, page.url(), action, async (request) => {
      assert(request.isNavigationRequest() && request.frame() === page.mainFrame());
      await page.waitForFunction(clearedInbox, prior, { polling: 50, timeout: 4000 });
      await assertSignals(page, loads, signals);
    });
  } finally {
    await prior.dispose();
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
  await whileHeld(page, origin + accountPath, focus, async () => {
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
  const refresh = () =>
    Promise.all([
      page.waitForResponse((res) => res.url() === origin + inbox && res.ok()),
      button(page, "刷新收件箱").click(),
    ]);
  await beforeReload(page, scene, 1, 0, async () => {
    // 在下一次整批读取时模拟另一窗口已经换号。避免刷新按钮滚入视野时误伤前一账号的单项复核。
    await page.route(
      origin + inbox,
      (route) => {
        scene.current = scene.second;
        return route.fallback();
      },
      { times: 1 },
    );
    await whileHeld(page, origin + accountPath, refresh, async () => {
      assert(scene.current === scene.second);
      await page.locator('.mail-list[aria-busy="true"]').waitFor();
      assert.equal(await page.locator(".mail-card").count(), 0);
      await assertSignals(page, 1, 0);
    });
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
    beforeReload(page, scene, 2, 1, () => button(dialog, "重试退出").click()),
  ]);
  assert.deepEqual(scene.logouts, [503, 200, 204]);
  assert(scene.current === null);
  await assertSignals(page, 3, 1);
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
