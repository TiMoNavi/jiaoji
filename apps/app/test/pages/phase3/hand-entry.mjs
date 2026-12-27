// 只对本机 dev:local 的内存测试登录运行，不使用预设回复或模拟页面接口。
// API_PORT=14771 AUTH_PUBLIC_ORIGIN=http://127.0.0.1:14772，不加载第三方配置。
// node --import tsx apps/app/test/pages/phase3/hand-entry.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { origin } from "./backend.mjs";
import { outputFolder, reviewPage, shot, viewports } from "./capture.mjs";

const button = (target, name) => target.getByRole("button", { name, exact: true });
const headline = "我喜欢把城市里的小路画成散步地图。";
const offer = "帮你把社区散步路线画成一张折页";
const nickname = "江舟";

function observe(page, checks) {
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/api/me/profile/first-step" && request.method() === "PUT") {
      const body = request.postDataJSON();
      checks.saved = body.headline === headline && body.offer?.text === offer && !body.interest;
    }
    if (path === "/api/me/profile/publish" && request.method() === "POST") checks.posts++;
  });
  page.on("response", (response) => {
    if (response.status() < 400) return;
    const path = new URL(response.url()).pathname;
    if (path.startsWith("/api/")) checks.status.push([response.status(), path.split("/")[2]]);
  });
}

async function register(page) {
  await page.goto(origin + "/api/auth/login?return_to=/events");
  await page.waitForURL(origin + "/api/dev/login");
  await page.getByPlaceholder("例如：主办方小李").fill("手填-" + randomUUID().slice(0, 10));
  await button(page, "登录").click();
  await page.getByPlaceholder("名字或昵称").fill(nickname);
  await button(page, "下一步").click();
  await button(page, "先跳过").click();
  const agreements = page.locator('input[type="checkbox"]');
  await agreements.nth(1).waitFor({ state: "attached" });
  assert.equal(await agreements.count(), 2);
  for (const consent of await agreements.all()) await consent.check();
  await button(page, "完成注册").click();
  await page.waitForURL(origin + "/events");
}

async function draft(page, take) {
  await page.goto(origin + "/chat");
  await page.getByLabel("我能帮忙的事").fill(offer);
  const about = page.getByLabel(/一句话介绍/);
  await about.fill(headline);
  await about.blur();
  assert.equal(await page.getByLabel("我感兴趣的事").inputValue(), "");
  await take("fill", about);
  await button(page, "只保存手填，去核对").click();
  const rows = page.locator(".iv-facts li[data-draft]");
  await rows.filter({ hasText: headline }).waitFor();
  assert.equal(await rows.count(), 2);
  await take("manual", rows.first());
  for (const text of [headline, offer]) {
    const target = rows.filter({ hasText: text });
    await button(target, "确认").click();
    await target.waitFor({ state: "detached" });
  }
  const current = page.locator(".iv-facts li");
  assert.equal(await current.filter({ hasText: "已确认" }).count(), 2);
  await take("confirmed", current.first());
  await button(page, "预览并发布").click();
}

async function publish(page, take) {
  const panel = page.getByRole("dialog", { name: "预览与发布" });
  const allow = panel.getByRole("checkbox", { name: /本次发布允许未登录访客/ });
  await allow.waitFor();
  assert(!(await allow.isChecked()));
  await allow.check();
  await take("preview", allow);
  await button(panel, "发布我的画像").click();
  const receipt = page.getByRole("dialog", { name: "发布好了" });
  await button(receipt, "复制链接").waitFor();
  await take("done", receipt);
  const account = await page.request.get(origin + "/api/me", { timeout: 12000 });
  assert(account.ok());
  const { handle, profile_published_at, share_path } = await account.json();
  assert(profile_published_at && share_path === "/p/" + handle);
  return share_path;
}

async function visitor(browser, viewport, address, folder) {
  const { page, errors } = await reviewPage(browser, viewport);
  try {
    await page.goto(origin + address);
    const profile = page.locator(".profile-document").first();
    await profile.getByText(nickname, { exact: true }).first().waitFor();
    await profile.getByText(headline, { exact: false }).first().waitFor();
    const text = await profile.innerText();
    assert(!text.includes("我需要") && !text.includes("联系方式"));
    await shot(page, folder, "hand-visitor");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function verify(browser, viewport, folder) {
  const { page, errors } = await reviewPage(browser, viewport);
  const checks = { step: "register", status: [], posts: 0, saved: false, conversations: 0 };
  try {
    observe(page, checks);
    await page.route("**/api/conversations**", (route) => {
      checks.conversations++;
      return route.abort();
    });
    const take = async (step, target) => {
      checks.step = step;
      await target.scrollIntoViewIfNeeded();
      await page.mouse.move(1, 1);
      await shot(page, folder, "hand-" + step);
    };
    await register(page);
    checks.step = "first";
    await draft(page, take);
    assert(checks.saved, "手填时只提交本人填写的内容");
    const path = await publish(page, take);
    assert.equal(checks.posts, 1);
    assert.equal(checks.conversations, 0);
    assert(!errors.length, "手填不应引起页面错误");
    checks.step = "visitor";
    await visitor(browser, viewport, path, folder);
    console.info("本机手填通过", viewport.width, "2 条确认、1 次发布、0 次对话、未登录读取");
  } catch (error) {
    console.error("本机手填", viewport.width, checks, error.name);
    throw error;
  } finally {
    await page.close();
  }
}

const [directory, width = "both"] = process.argv.slice(2);
assert.equal(origin, "http://127.0.0.1:14772");
assert(["390", "1440", "both"].includes(width));
const folder = await outputFolder(directory);
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const view of viewports)
    if (width === "both" || String(view.width) === width) await verify(browser, view, folder);
} finally {
  await browser.close();
}
