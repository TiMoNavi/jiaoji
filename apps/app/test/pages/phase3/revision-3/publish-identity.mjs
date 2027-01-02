// node --import tsx apps/app/test/pages/phase3/revision-3/publish-identity.mjs [390|1440|both]
// 每一项用两个共享虚构登录状态的标签。没有真实账号、模型或接口，不保存截图或页面正文。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixtureCookie, origin } from "../backend.mjs";
import { viewports } from "../capture.mjs";
import { button } from "../checklist-actions.mjs";
import { localOnly } from "../local-only.mjs";
import { consentPath, draftPath, publishPath, reportFailure, stories } from "./publish-fixture.mjs";
import {
  blockStorage,
  checking,
  closed,
  monitor,
  preview,
  refocus,
  sameUser,
} from "./publish-identity-checks.mjs";
import {
  accountPath,
  held,
  identitySample,
  logout,
  openOther,
  readerPath,
  routeIdentity,
  switchUser,
} from "./publish-identity-data.mjs";

const actions = { stories: draftPath, publish: publishPath, consent: consentPath };

async function click(scene, action, selected) {
  const { first, panel, review } = scene;
  if (action === "publish") {
    first.expected = selected ? [stories[0]] : [];
    return button(panel, "确认并发布").click();
  }
  if (action === "stories") {
    first.expected = "draft";
    return button(review, "让 AI 提炼短句").click();
  }
  assert.equal(action, "consent");
  first.expected = "consent";
  const permission = panel.getByRole("checkbox", { name: /允许同场的人用 AI 找到我/ });
  assert(await permission.isChecked());
  await permission.click();
}

async function beforeWrite(scene, { action, selected }) {
  await switchUser(scene);
  await click(scene, action, selected);
  await closed(scene);
  assert.deepEqual(scene.actions, ["another"], "换号后只允许核对身份");
  assert.equal(scene.first.publications.length, 0);
}

async function late(scene, { action, selected }) {
  await held(
    scene,
    actions[action],
    () => click(scene, action, selected),
    async () => {
      assert.deepEqual(scene.actions, ["owner", action]);
      await switchUser(scene);
    },
  );
  await closed(scene);
  assert.deepEqual(scene.actions, ["owner", action, "another"]);
}

async function lateReader(scene) {
  await held(
    scene,
    readerPath,
    () => button(scene.panel, "完整画像").click(),
    async () => {
      assert.deepEqual(scene.actions, ["reader"]);
      await switchUser(scene);
    },
  );
  await closed(scene);
  assert.deepEqual(scene.actions, ["reader", "another"]);
}

async function focus(scene, { failed }) {
  const { page, other } = scene;
  await blockStorage(page);
  await blockStorage(other);
  const verify = () =>
    held(
      scene,
      accountPath,
      () => refocus(page),
      () => checking(scene),
    );
  await verify();
  await sameUser(scene);
  assert.deepEqual(scene.actions, ["owner"]);
  scene.actions.length = 0;
  if (failed) scene.failedCheck = true;
  else await switchUser(scene);
  await verify();
  await closed(scene, failed);
  assert.deepEqual(scene.actions, [failed ? "failed" : "another"]);
}

async function cancel(scene) {
  const cancelled = scene.page
    .waitForEvent("requestfailed", {
      predicate: (request) => request.url() === origin + draftPath,
      timeout: 10000,
    })
    .catch(() => undefined);
  await held(
    scene,
    draftPath,
    () => click(scene, "stories"),
    async () => {
      await scene.review.getByRole("status").filter({ hasText: "正在起草" }).waitFor();
      await logout(scene);
      await closed(scene, false, 1);
    },
  );
  assert(await cancelled, "退出后未取消正在起草的请求");
  await closed(scene, false, 1);
  assert.deepEqual(scene.actions, ["owner", "stories"]);
}

async function mismatched(scene, { action }) {
  if (action) await click(scene, action, false);
  await closed(scene);
  assert.deepEqual(
    scene.actions.filter((step) => step !== "owner"),
    action ? [action] : [],
  );
}

const checks = [
  { name: "禁用存储复焦与换号", run: focus, selected: true },
  { name: "禁用存储复焦核对失败", run: focus, selected: true, failed: true },
  { name: "同版未选时换号发布", run: beforeWrite, action: "publish" },
  { name: "同版已选时换号发布", run: beforeWrite, action: "publish", selected: true },
  { name: "换号起草", run: beforeWrite, action: "stories" },
  { name: "换号修改推荐设置", run: beforeWrite, action: "consent" },
  { name: "起草回包迟到", run: late, action: "stories" },
  { name: "发布回包迟到", run: late, action: "publish", selected: true },
  { name: "推荐设置回包迟到", run: late, action: "consent" },
  { name: "完整画像预览迟到", run: lateReader },
  { name: "另一窗口退出并取消起草", run: cancel },
  { name: "草稿归属不符", run: mismatched, mismatch: "/api/me/profile/draft" },
  { name: "推荐设置归属不符", run: mismatched, mismatch: "/api/account/consents" },
  { name: "发布回执归属不符", run: mismatched, mismatch: publishPath, action: "publish" },
];

async function start(context, scene, check) {
  scene.mismatch = check.mismatch;
  scene.other = await openOther(context, scene);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(90000);
  await page.clock.setFixedTime(new Date(scene.first.when));
  await localOnly(page, scene.errors);
  await routeIdentity(page, scene);
  await monitor(page, !check.selected);
  scene.page = page;
  scene.panel = page.getByRole("region", { name: "预览与发布" });
  scene.review = scene.panel.getByRole("region", { name: "发布前核对卡片短句" });
  await page.goto(origin + "/chat?event=" + scene.first.eventId + "&step=review");
  scene.document = await page.evaluateHandle(() => document);
  if (check.run !== mismatched || check.action) await preview(scene, check.selected);
}

async function inspect(browser, viewport, check) {
  const scene = await identitySample();
  const context = await browser.newContext({
    viewport,
    isMobile: viewport.width === 390,
    hasTouch: viewport.width === 390,
    deviceScaleFactor: 1,
    serviceWorkers: "block",
    reducedMotion: "reduce",
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
  });
  try {
    await context.addCookies([fixtureCookie]);
    await start(context, scene, check);
    await check.run(scene, check);
    if (scene.failure || scene.first.failure) throw scene.failure ?? scene.first.failure;
    assert.deepEqual(scene.errors, []);
    console.info(viewport.width, check.name, "通过");
  } catch (failure) {
    reportFailure(scene.failure ?? scene.first.failure ?? failure, [viewport.width, check.name]);
  } finally {
    await context.close();
  }
}

const width = process.argv[2] ?? "both";
assert(["390", "1440", "both"].includes(width));
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  headless: true,
  args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"],
});
try {
  for (const viewport of viewports) {
    if (width !== "both" && String(viewport.width) !== width) continue;
    for (const check of checks) await inspect(browser, viewport, check);
  }
} catch (error) {
  reportFailure(error, "准备跨窗口样例");
} finally {
  await browser.close();
}
