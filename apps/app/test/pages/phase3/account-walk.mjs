// 只对本机 dev:local 的内存服务执行。注册、修改、上传和成功退出均用新建的虚构账号。
// node --import tsx apps/app/test/pages/phase3/account-walk.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { origin } from "./backend.mjs";
import { outputFolder, reviewPage, shot, sequence, viewports } from "./capture.mjs";
import { register } from "./local-account.mjs";
import { makeMedia } from "./media.mjs";

const button = (root, name) => root.getByRole("button", { name, exact: true });
const editor = (page) => page.getByRole("dialog", { name: "编辑资料" });
const failure = (route, status, code, message) =>
  route.fulfill({ status, json: { error: { code, message } } });

async function observe(page) {
  const writes = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET" && path.startsWith("/api/"))
      writes.push(request.method() + " " + path);
  });
  await page.route(origin + "/api/me", (route) =>
    failure(route, 503, "unavailable", "主页暂时无法读取，请重试"),
  );
  await page.route(
    origin + "/api/account/handle",
    (route) => {
      assert.equal(route.request().postDataJSON().handle, "river-walk");
      return failure(route, 409, "conflict", "该主页地址已被占用");
    },
    { times: 1 },
  );
  await page.route(
    origin + "/api/auth/logout",
    (route) => failure(route, 503, "unavailable", "登录服务暂时不可用"),
    { times: 1 },
  );
  return writes;
}

async function loadPage({ page, take, folder }) {
  await page.goto(origin + "/me#account");
  const main = page.locator("main.mp");
  await main.getByRole("alert").filter({ hasText: "主页暂时无法读取" }).waitFor();
  assert.equal(await main.locator(".mp-loading").count(), 0);
  await take("error");
  await page.unroute(origin + "/api/me");
  await button(main, "重试").click();
  await page.getByRole("heading", { name: "账号设置", exact: true }).waitFor();
  assert.equal(await main.getByRole("alert").count(), 0);
  await sequence(page, folder, "account-settings", ".mp-hero");
  await button(main, "修改头像和昵称").click();
  await editor(page).waitFor();
  await take("edit");
}

async function change({ page, take, writes, handle }) {
  const dialog = editor(page);
  const nickname = dialog.getByRole("textbox", { name: /昵称/ });
  const input = dialog.getByRole("textbox", { name: /主页地址/ });
  const save = button(dialog, "保存");
  await nickname.fill("青川");
  await input.fill("a--b");
  await save.click();
  await dialog.getByRole("alert").filter({ hasText: "请核对主页地址" }).waitFor();
  assert.equal(writes.length, 0);
  await take("invalid");
  await input.fill("River-Walk");
  await save.click();
  await dialog
    .getByRole("alert")
    .filter({ hasText: /昵称已保存.*地址已被占用/ })
    .waitFor();
  assert.equal(await nickname.inputValue(), "青川");
  await take("taken");
  await input.fill(handle);
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(writes, [
    "PATCH /api/me",
    "PATCH /api/account/handle",
    "PATCH /api/account/handle",
  ]);
  await page.reload();
  await button(page, "修改头像和昵称").click();
  assert.equal(await nickname.inputValue(), "青川");
  assert.equal(await input.inputValue(), handle);
  await take("saved");
}

async function changeAvatar({ page, take, writes, avatar }) {
  const dialog = editor(page);
  const picker = dialog.locator('input[type="file"]');
  await picker.setInputFiles({ name: "手绘.png", mimeType: "image/png", buffer: avatar });
  await button(dialog, "移除").waitFor();
  await dialog.locator('img[src*="/api/avatars/"]').first().waitFor();
  assert.equal(writes.at(-1), "PUT /api/me/avatar");
  await take("portrait");
  await button(dialog, "移除").click();
  await button(dialog, "移除").waitFor({ state: "hidden" });
  assert.equal(writes.at(-1), "DELETE /api/me/avatar");
  await dialog.locator('img[src="/avatars/default-circle.png"]').waitFor();
  await take("default");
  await button(dialog, "取消").click();
  await dialog.waitFor({ state: "hidden" });
}

async function signOut({ page, take, writes }) {
  const out = button(page.locator("main.mp"), "退出登录");
  await out.click();
  const dialog = page.getByRole("dialog", { name: "退出登录失败" });
  await dialog.getByRole("alert").waitFor();
  assert.equal(page.url(), origin + "/me#account");
  assert.deepEqual(
    writes.filter((row) => row.endsWith("/logout")),
    ["POST /api/auth/logout"],
  );
  const box = await dialog.boundingBox();
  assert(box.height < page.viewportSize().height / 2, "退出失败的弹窗不应占满屏幕");
  assert((await button(dialog, "重试退出").boundingBox()).height >= 44);
  await take("retry");
  const success = page.waitForResponse(
    (response) => response.url() === origin + "/api/auth/logout" && response.status() === 204,
  );
  await button(dialog, "重试退出").click();
  await success;
  await page.waitForURL(origin + "/");
  assert.equal(writes.filter((row) => row.endsWith("/logout")).length, 2);
  const active = await page.request.get(origin + "/api/account/me", { timeout: 10000 });
  assert.equal(active.status(), 401);
}

async function inspect(browser, viewport, folder, avatar) {
  const { page, errors } = await reviewPage(browser, viewport);
  const takes = [];
  const take = async (name) => {
    await page.mouse.move(1, 1);
    await shot(page, folder, "account-" + name);
    takes.push(name);
  };
  try {
    await register(page, "小川");
    const writes = await observe(page);
    const ctx = { page, writes, take, folder, avatar, handle: "green-river-" + viewport.width };
    await loadPage(ctx);
    await change(ctx);
    await changeAvatar(ctx);
    await signOut(ctx);
    const failures = errors.filter(
      (message) => !/^控制台错误 Failed to load resource: .*\b(409|503)\b/.test(message),
    );
    assert.deepEqual(failures, []);
    assert.equal(errors.filter((message) => /\b409\b/.test(message)).length, 1);
    assert(errors.filter((message) => /\b503\b/.test(message)).length >= 2);
    console.info("本机账号走查通过", viewport.width, takes.length, writes);
  } catch (failure) {
    console.error("已核对", takes, "错误数", errors.length);
    throw failure;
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
  const avatar = [...(await makeMedia(browser)).values()][0];
  for (const view of viewports)
    if (width === "both" || width === String(view.width))
      await inspect(browser, view, folder, avatar);
} finally {
  await browser.close();
}
