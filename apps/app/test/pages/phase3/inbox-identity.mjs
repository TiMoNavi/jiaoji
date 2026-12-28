// node --import tsx apps/app/test/pages/phase3/inbox-identity.mjs [390|1440|both] [reduce|no-preference|both]
// 仅需本机前端。两个真实页面共享一个隔离上下文，所有接口由虚构样例响应，不写截图或影片。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { origin } from "./backend.mjs";
import { viewports } from "./capture.mjs";
import { localOnly } from "./local-only.mjs";
import { inbox } from "./inbox-access.mjs";
import {
  accountPath,
  identityScene,
  logoutPath,
  observeFocus,
  observeRetirement,
  routeScene,
} from "./inbox-identity-data.mjs";

const button = (root, name) => root.getByRole("button", { name, exact: true });
const exact = (root, text) => root.getByText(text, { exact: true });
const list = (page) => page.locator('.mail-list[aria-busy="false"]');
const channelValue = ".jj-friend-channels > div > dd:first-of-type";

// 监测换号时是否短暂出现了新旧两套信息，整页刷新后仍然保留异常计数。
function watchIdentity({ first, second }) {
  if (window !== window.top || location.pathname !== "/inbox") return;
  const count = (key) => Number(sessionStorage.getItem("walk-" + key));
  const mark = (key) => sessionStorage.setItem("walk-" + key, String(count(key) + 1));
  mark("inbox");
  const original = count("inbox") === 1;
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
      (content(second) && (original || heading(first) || count("cleared"))) ||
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
      read("cleared"),
      read("invalid"),
      read("mixed"),
      Number(localStorage.getItem("jiaoji-account-logout") !== null),
    ];
  });
  assert.deepEqual(
    counts,
    [loads, signals, signals, 0, 0, signals],
    "页面刷新、退出通知或账号归属不符",
  );
}

async function assertFriend(ready, { accepted, channel }) {
  const card = ready.locator(".mail-card[data-contact]");
  await card.locator("[data-message]").scrollIntoViewIfNeeded();
  const field = card.locator(channelValue);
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

async function deadline(task, milliseconds) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("核对超时")), milliseconds);
  });
  try {
    return await Promise.race([task, timeout]);
  } finally {
    clearTimeout(timer);
  }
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
    const [request] = await deadline(Promise.all([page.waitForRequest(path), action()]), 15000);
    await deadline(inspect(request), 10000);
  } finally {
    resume();
  }
}

// 浏览器已开始导航时，不再向旧页发送求值请求。只等预先安装的观察器传回三个计数。
async function watchLogout(page, retry) {
  let report;
  const counts = new Promise((resolve) => {
    report = resolve;
  });
  await page.exposeBinding("reportInboxClear", ({ frame }, titles, nodes, matches) => {
    if (frame === page.mainFrame()) report([titles, nodes, matches]);
  });
  await whileHeld(page, page.url(), retry, async (request) => {
    assert(request.isNavigationRequest() && request.frame() === page.mainFrame());
    const measured = await deadline(counts, 5000);
    assert.deepEqual(measured, [1, 0, 0], "旧收件箱未清除申请与好友渠道");
  });
}

async function checkFocus(page, selector) {
  const target = list(page).locator(selector);
  await target.scrollIntoViewIfNeeded();
  const snapshot = await target.evaluateHandle(observeFocus);
  // 自动化浏览器可能让两个标签都保持窗口焦点。只模拟并排窗口的失焦和复焦，不合成 storage。
  const focus = () =>
    page.evaluate(() => {
      if (document.hidden) throw new Error("收件箱不在前台");
      window.dispatchEvent(new FocusEvent("blur"));
      window.dispatchEvent(new FocusEvent("focus"));
    });
  try {
    await whileHeld(page, origin + accountPath, focus, async () => {
      const checking = page.locator(".mail-list[data-checking]");
      await checking.waitFor({ state: "attached" });
      assert(await checking.isHidden(), "身份核对中仍显示旧内容");
      const child = checking.locator(selector);
      assert.equal(await child.count(), 1);
      assert(await child.isHidden(), "身份核对中仍显示内部内容");
      assert(
        await child.evaluate((node, state) => state.concealed(node), snapshot),
        "核对开始时内容未立即隐藏，或原节点、布局和滚动位置发生变化",
      );
    });
    await target.waitFor();
    assert(
      await target.evaluate((node, state) => state.restored(node), snapshot),
      "复焦后未保留原节点、布局或滚动位置",
    );
  } finally {
    await snapshot.dispose();
  }
}

async function retainSupplement(page) {
  const tabs = page.locator(".mail-tabs");
  await button(tabs, "发出的").click();
  await button(list(page), "补一句").click();
  const edit = list(page).getByRole("textbox", { name: "补充留言" });
  const send = list(page).getByRole("button", { name: "发送补充", exact: true, disabled: false });
  const draft = "还想讨论下周试走的时间。";
  await edit.fill(draft);
  // 等表单确认补句可发送再切换焦点，全程不提交。
  await send.waitFor();
  await checkFocus(page, "textarea");
  await send.waitFor();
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
  const [titles, nodes, matches] = await page.evaluate(() => window.readInboxCounts());
  assert(titles === 1 && nodes > 0 && matches > 0, "换号前没有看到旧申请");
  // 新账号的申请先到，身份答复暂不放行。此时未触发重载，可直接核验原文档。
  await page.route(
    origin + inbox,
    (route) => {
      scene.current = scene.second;
      return route.fallback();
    },
    { times: 1 },
  );
  const inspectBeforeReload = async () => {
    assert(scene.current === scene.second);
    await page.locator('.mail-list[aria-busy="true"]').waitFor();
    const remaining = await page.evaluate(() => window.readInboxCounts());
    assert.deepEqual(remaining, [1, 0, 0], "换号核实前出现了申请或渠道");
    await assertSignals(page, 1, 0);
  };
  await Promise.all([
    page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame()),
    whileHeld(page, origin + accountPath, refresh, inspectBeforeReload),
  ]);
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
      (url) =>
        url.pathname === "/login" &&
        url.searchParams.get("return_to") === "/inbox?event_id=" + scene.eventId,
      { timeout: 15000 },
    ),
    watchLogout(page, () => button(dialog, "重试退出").click()),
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

let stage = "准备本机样例";

async function checkSameAccount(page, first, second) {
  await assertInbox(page, first, second);
  stage = "好友渠道复焦";
  await checkFocus(page, ".mail-card[data-contact] " + channelValue);
  await assertFriend(list(page), first.labels);
  stage = "补句复焦";
  await retainSupplement(page);
  await assertInbox(page, first, second);
  await assertSignals(page, 1, 0);
}

async function inspect(browser, viewport, reducedMotion) {
  const scene = identityScene();
  const context = await browser.newContext({
    viewport,
    hasTouch: viewport.width === 390,
    isMobile: viewport.width === 390,
    serviceWorkers: "block",
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    reducedMotion,
  });
  context.setDefaultTimeout(15000);
  context.setDefaultNavigationTimeout(90000);
  try {
    const settings = await openPage(context, scene, "settings");
    await openSettings(settings, scene.first);
    const page = await openPage(context, scene, "inbox");
    const { first, second } = scene;
    const labels = { first: first.labels, second: second.labels };
    await page.addInitScript(watchIdentity, labels);
    await page.addInitScript(observeRetirement, labels);
    await page.goto(origin + "/inbox?event_id=" + scene.eventId);
    const reduced = await page.evaluate(
      () => matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    assert.equal(reduced, reducedMotion === "reduce", "浏览器动态效果偏好未生效");
    await checkSameAccount(page, first, second);
    stage = "切换账号";
    await switchAccount(page, scene);
    await openSettings(settings, second);
    stage = "退出失败";
    await logoutFails(settings, page, scene);
    stage = "正式退出与登录跳转";
    await logoutSucceeds(settings, page, scene);
    assert.equal(scene.errors.length, 0, "账号走查存在页面异常或未登记的请求");
    console.info("收件箱跨页核对通过，渠道与补句复焦、换号、两次退出失败、正式退出通知");
  } finally {
    await context.close();
  }
}

async function run() {
  const width = process.argv[2] ?? "both";
  const motion = process.argv[3] ?? "reduce";
  const modes = ["reduce", "no-preference"];
  assert(["390", "1440", "both"].includes(width));
  assert(motion === "both" || modes.includes(motion));
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost"],
  });
  try {
    for (const viewport of viewports) {
      if (width !== "both" && String(viewport.width) !== width) continue;
      for (const mode of motion === "both" ? modes : [motion]) {
        stage = "打开本机样例";
        await inspect(browser, viewport, mode);
      }
    }
  } finally {
    await browser.close();
  }
}

try {
  await run();
} catch {
  console.error("收件箱跨页走查未通过", stage);
  process.exitCode = 1;
}
