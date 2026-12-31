// node --import tsx apps/app/test/pages/phase3/entrance.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { openFixtures } from "./backend.mjs";
import { fillRegistrationContact } from "../registration.mjs";
import { outputFolder, viewports } from "./capture.mjs";
import { eventFor } from "./events.mjs";
import { makeMedia } from "./media.mjs";
import {
  collection,
  delay,
  eligibility,
  exercise,
  invalid,
  record,
  sample,
  site,
} from "./entrance-fixture.mjs";

const visit = (page, path) => page.goto(site + path, { waitUntil: "domcontentloaded" });
const button = (scope, name) => scope.getByRole("button", { name, exact: true });

async function publicPages(context) {
  const { page } = context;
  await visit(page, "/");
  await page.locator("#top h1").waitFor();
  await page.locator("#top a[href='/go']").first().waitFor();
  await page.waitForFunction(() => {
    const actions = document.querySelector("#top .hero-actions");
    return actions && Number(getComputedStyle(actions).opacity) >= 0.99;
  });
  await record(context, "home", "公开首页 · 产品默认插图");
  const menu = button(page, "打开导航");
  if (await menu.isVisible()) {
    await menu.click();
    await button(page, "收起导航").waitFor();
    await record(context, "menu", "手机首页导航");
    await button(page, "收起导航").click();
  }
  assert((await page.locator('a[href="/organizer/new"]').count()) > 0);
  await visit(page, "/terms");
  await page.getByRole("heading", { level: 1, name: /服务条款/ }).waitFor();
  await record(context, "terms", "服务条款", "article");
  await page.locator("article a[href='/privacy']").first().click();
  await page.waitForURL(site + "/privacy");
  await page.getByRole("heading", { level: 1, name: /隐私政策/ }).waitFor();
  await record(context, "privacy", "隐私政策", "article");
}

async function gateway(context) {
  const { page, failures } = context;
  const path = "/api/account/me";
  const release = delay(context, path);
  failures.set(path, 503);
  try {
    await visit(page, "/go");
    await page.getByRole("status").filter({ hasText: "正在进入" }).waitFor();
    await record(context, "go-loading", "登录状态读取中");
  } finally {
    release();
  }
  await page.getByRole("alert").filter({ hasText: "暂时无法读取" }).waitFor();
  await record(context, "go-retry", "登录状态暂不可用");
  failures.delete(path);
  await button(page, "重试").click();
  await page.waitForURL(site + "/events");
  await page.locator("#mv-join").waitFor();
}

async function login(context) {
  const { page, test } = context;
  const target = test.event.route + "?join=1";
  const loginRequest = page.waitForResponse(
    (res) => new URL(res.url()).pathname === "/api/auth/login",
  );
  await page.goto(site + "/login?return_to=" + encodeURIComponent(target), { waitUntil: "commit" });
  const redirected = await loginRequest;
  assert.equal(redirected.status(), 204);
  assert.equal(context.login, target);
  await page.getByText("正在前往交集登录…", { exact: true }).waitFor();
  const retry = page.getByRole("link", { name: "继续登录" });
  await retry.waitFor();
  const link = new URL(await retry.getAttribute("href"), site);
  assert.equal(link.origin, site);
  assert.equal(link.pathname, "/api/auth/login");
  assert.equal(link.searchParams.get("return_to"), target);
  await record(context, "login", "登录转交 · 仅截取本地跳转提示");
  const again = page.waitForResponse((res) => new URL(res.url()).pathname === "/api/auth/login");
  await retry.press("Enter");
  assert.equal((await again).status(), 204);
  assert.equal(context.login, target);
  assert.equal(context.calls.filter(({ path }) => path === "/api/auth/login").length, 2);
}

async function start(context) {
  const { page } = context;
  await visit(page, "/start");
  const enter = button(page, "开始");
  await page.locator(".tp-onboard-foot button[type=submit]:enabled").waitFor();
  assert(await enter.isVisible());
  await record(context, "start", "主动打开个人介绍");
  await enter.click();
  await page.getByPlaceholder("没有你的？自己写一个").waitFor();
  await record(context, "intro", "主动填写身份");
  await button(page, "上一步").click();
  await enter.waitFor();
}

async function registration(context) {
  const { page, test } = context;
  await visit(page, "/register");
  const name = page.getByRole("textbox", { name: "名字或昵称" });
  await name.fill("小芦");
  await record(context, "register", "新账号填写称呼");
  await button(page, "下一步").click();
  await page.getByRole("heading", { name: "别人怎么联系你？" }).waitFor();
  assert(await button(page, "下一步").isDisabled());
  await record(context, "contact", "任选一种联系方式，默认仅交换后可见");
  await fillRegistrationContact(page);
  const code = page.getByRole("textbox", { name: "活动邀请码" });
  await code.waitFor();
  assert(await button(page, "完成注册").isDisabled());
  await record(context, "code", "可选邀请码");
  await code.fill("XX");
  await page.locator('#invite-status[data-state="bad"]').waitFor();
  assert(!context.calls.some((item) => item.path === "/api/invites/XX"));
  await code.fill(invalid);
  await page.getByText(/没有找到这个邀请码/).waitFor();
  await record(context, "invalid-code", "邀请码未找到");
  await code.fill(test.event.visitor.code.toLowerCase());
  await page.locator('#invite-status[data-state="ok"]').waitFor();
  await page.getByRole("checkbox", { name: /隐私政策/ }).check();
  await page.reload();
  await page.locator('#invite-status[data-state="ok"]').waitFor();
  assert.equal(await code.inputValue(), test.event.visitor.code);
  assert.equal(await page.getByRole("checkbox", { checked: true }).count(), 0);
  await agreement(context);
}

async function agreement(context) {
  const { page } = context;
  const submit = button(page, "进入活动");
  const fields = page.locator(".tp-register-agree");
  await fields.waitFor();
  assert(await submit.isDisabled());
  assert.equal(await fields.locator("a[href='/privacy'],a[href='/terms']").count(), 2);
  await fields.getByRole("checkbox", { name: /隐私政策/ }).check();
  assert(await submit.isDisabled());
  await fields.getByRole("checkbox", { name: /服务条款/ }).check();
  assert(await submit.isEnabled());
  await record(context, "consent", "提交注册前本人确认");
  await submit.click();
  await page.getByRole("alert").filter({ hasText: "注册暂时不可用" }).waitFor();
  assert(await submit.isEnabled());
  await record(context, "register-retry", "提交注册失败，可重试");
}

async function expired(context) {
  const { page, failures } = context;
  failures.set("/api/auth/registration", 401);
  await visit(page, "/register");
  await button(page, "重新登录").waitFor();
  await record(context, "expired", "注册会话已过期");
}

async function loadList(context) {
  const { page, test } = context;
  await page
    .locator(".mv .mv-kicker")
    .filter({ hasText: test.member["/api/account/me"].display_name })
    .waitFor();
  await page.locator(".mv .mv-group").first().waitFor();
  await page.waitForFunction(() => !document.querySelector(".mv-poster-skel"));
}

async function listFailure(context) {
  const { page, failures } = context;
  const path = "/api/events";
  const release = delay(context, path);
  failures.set(path, 503);
  try {
    await visit(page, "/events");
    await page.locator(".mv [role=status]").filter({ hasText: /加载/ }).waitFor();
    await record(context, "events-loading", "正在加载活动列表");
  } finally {
    release();
  }
  await page.locator(".mv [role=alert]").waitFor();
  await record(context, "events-error", "读取活动列表失败");
  failures.delete(path);
  await page.reload();
  await loadList(context);
}

async function eventStates(context) {
  const { page, test } = context;
  collection(test, "empty");
  await listFailure(context);
  const join = page.locator("#mv-join");
  assert.equal(await page.locator(".mv-poster[data-phase]").count(), 0);
  await record(context, "events-empty", "尚未参加活动", ".mv");
  const search = join.getByRole("textbox", { name: "邀请码" });
  await search.fill("AAA");
  assert(await button(join, "查看").isDisabled());
  await search.fill(invalid.toLowerCase());
  assert.equal(await search.inputValue(), invalid);
  context.allowInvalid = true;
  await button(join, "查看").click();
  await page.getByRole("heading", { name: "没有找到这场活动" }).waitFor();
  assert(
    test.requests.some(
      (row) => row.signed && row.path === "/api/invites/" + invalid && row.status === 404,
    ),
  );
  await record(context, "missing", "邀请页无法找到活动");
  await page.getByRole("link", { name: "去我的活动" }).click();
  await page.waitForURL(site + "/events");
  await loadList(context);
}

async function cards(context) {
  const { page, test } = context;
  const labels = {
    single: "参加一场活动",
    multi: "多场活动、待审批与往期",
    owner: "主办活动与草稿",
  };
  for (const mode of Object.keys(labels)) {
    const list = collection(test, mode);
    await visit(page, "/events");
    await loadList(context);
    const cards = page.locator(".mv .mv-poster[data-phase]");
    const rows = [...list.joined, ...list.organized];
    assert.equal(await cards.count(), rows.length);
    for (const item of rows) {
      const href = item.role === "organizer" ? "/organizer/" + item.id : "/e/" + item.code;
      const card = page.locator('.mv .mv-poster[href="' + href + '"]');
      assert((await card.getAttribute("aria-label")).includes(item.title));
    }
    if (mode === "multi") {
      assert.equal(await cards.first().getAttribute("data-phase"), "live");
      assert.equal(await page.locator('.mv-chip[data-state="pending"]').count(), 1);
      assert.equal(await page.locator('.mv-poster[data-phase="ended"]').count(), 1);
    }
    await record(context, "events-" + mode, labels[mode], ".mv");
  }
}

async function pending(context) {
  const { page, test } = context;
  eligibility(test, "pending");
  await visit(page, "/start?code=" + test.event.visitor.code);
  await button(page, "待审核 · 查看申请").waitFor();
  assert.equal(new URL(page.url()).pathname, test.event.route);
  await record(context, "waiting", "登录后返回指定场次，等待审批");
  await button(page, "待审核 · 查看申请").click();
  const progress = page.getByRole("dialog", { name: "报名进度" });
  await button(progress, "刷新进度").waitFor();
  await button(progress, "撤回申请").click();
  await button(progress, "确认撤回申请").waitFor();
  await record(context, "withdraw", "撤回待审申请前的二次确认");
  await button(progress, "取消").click();
  await button(progress, "关闭").click();
  assert(!context.calls.some(({ path }) => path.endsWith("/leave")));
}

async function denied(context) {
  const { page, test } = context;
  eligibility(test, "left");
  await visit(page, test.event.route);
  await button(page, "申请参加").click();
  const dialog = page.getByRole("dialog", { name: "报名参加" });
  await button(dialog, "申请参加").waitFor();
  await record(context, "reapply", "曾退出或未通过，重新申请前需确认");
  await button(dialog, "取消").click();
  eligibility(test, "removed");
  await visit(page, test.event.route);
  await button(page, "无法报名").waitFor();
  assert(await button(page, "无法报名").isDisabled());
  assert.equal(await button(page, "核对名单").count(), 0);
  assert.equal(await page.locator(".mh[data-event-id]").count(), 0);
  assert(!context.calls.some(({ method }) => method !== "GET"));
  assert(!test.requests.some((row) => row.path.endsWith("/home")));
  await record(context, "removed", "已移出，仅可联系主办方恢复");
}

export async function reviewEntrance(browser, fixtures, viewport, folder) {
  const event = await eventFor(0);
  const media = await makeMedia(browser);
  const avatar = Array.from(media).find(([key]) => key.startsWith("/api/avatars/"))?.[1];
  assert(avatar);
  const records = [];
  const scope = { browser, fixtures, viewport, folder, avatar, records };
  for (const run of [publicPages, login, registration, expired])
    await exercise(scope, sample(event), false, run);
  for (const run of [gateway, start, eventStates, cards, pending, denied])
    await exercise(scope, sample(event), true, run);
  return {
    source:
      "真实产品页面，本机虚构活动与账号。首页使用产品默认插图，二维码指向示例域名；登录不连接认证平台。",
    viewport,
    records,
  };
}

async function run() {
  const [directory, width = "both"] = process.argv.slice(2);
  assert(["390", "1440", "both"].includes(width));
  const folder = await outputFolder(directory);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of viewports) {
        if (width !== "both" && String(viewport.width) !== width) continue;
        const result = await reviewEntrance(browser, fixtures, viewport, folder);
        await writeFile(
          join(folder, "entrance-" + viewport.width + ".json"),
          JSON.stringify(result, null, 2) + "\n",
        );
        console.info("首页、活动与注册入口", viewport.width, result.records.length);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run();
