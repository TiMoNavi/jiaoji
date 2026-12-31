// node --import tsx apps/app/test/pages/phase3/management.mjs <仓库外目录> [390|1440|both]
import { photographer } from "./management-capture.mjs";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { ACTIVITY_BLOCKS, widgetEntries } from "@jiaoji/schema";
import { checkTab, openTab, openEditor } from "../organizer-navigation.mjs";
import { checkSchedule, periods, editTime } from "./management-time.mjs";
import { openFixtures, origin } from "./backend.mjs";
import { outputFolder, reviewPage, viewports } from "./capture.mjs";
import {
  managementCase,
  managementRoute,
  replacementCode,
  themes,
} from "./management-fixtures.mjs";

const button = (root, name) => root.getByRole("button", { name, exact: true });
const link = (root, name) => root.getByRole("link", { name, exact: true });
const text = (root, value) => root.getByText(value, { exact: true });

async function expandSetup(page) {
  const setup = page.locator("#event-setup");
  await setup.locator("summary").waitFor();
  if ((await setup.getAttribute("open")) === null) await setup.locator("summary").click();
  await button(setup, "刷新设置").waitFor();
  return setup;
}

async function verifyEntrances(page, { event, setup }) {
  const summary = await expandSetup(page);
  const expected = new Map();
  for (const { kind, pages, home, label } of ACTIVITY_BLOCKS) {
    if (!pages.includes("member")) continue;
    const opened = setup.activities.some((row) => row.kind === kind && row.open);
    expected.set(home.panelTitle ?? label, opened);
  }
  const selected = event.settings.entrances?.order ?? [];
  for (const { kind, id, initial, title, open } of widgetEntries(event.settings)) {
    if (id || initial === "always" || selected.includes(kind)) expected.set(title, open);
  }
  const links = summary.locator(".org-availability a");
  assert.equal(await links.count(), expected.size);
  for (const [name, opened] of expected) {
    const entry = summary.getByRole("link", { name, exact: true });
    assert.equal(await entry.getAttribute("data-open"), String(opened), name);
  }
}

async function settingsPage(page, panel) {
  await openTab(page, "设置");
  await page.locator('.console-body a[href="#event-' + panel + '"]').click();
}

async function overview({ page, state, picture }) {
  const { event, template, plan } = state;
  await text(page.locator("#event-top"), event.info.title).waitFor();
  await checkTab(page, "首页");
  if (event.status === "draft") await text(page, themes[template][0] + " · 草稿").waitFor();
  else await text(page.locator(".console-hero"), "正在进行").waitFor();
  await verifyEntrances(page, state);
  await picture(template, "#event-top");
  await checkSchedule(page, plan);
  if (event.status === "published") {
    await settingsPage(page, "report");
    await button(page.locator("#event-report"), "导出签到").waitFor();
  }
  await openTab(page, "首页");
}

async function checkDraft({ page, state }) {
  const review = page.locator("#event-overview");
  assert.equal(await button(review, "发布活动").count(), 0);
  if (state.template === "custom") {
    await text(review, "管理员可以完善设置，发布需要创建者本人确认。").waitFor();
    await openTab(page, "设置");
    assert.equal(
      await page.locator('a[href="#event-duplicate"],a[href="#event-delete"]').count(),
      0,
    );
  } else {
    const issue = review.getByRole("link", { name: /请填写地点/ });
    assert.equal(await issue.getAttribute("href"), "#event-edit");
    await issue.click();
    await checkTab(page, "设置");
    const editor = await openEditor(page, "location");
    assert.equal(await editor.getByRole("textbox").inputValue(), "");
    await button(editor, "关闭").click();
  }
  assert.equal(await page.locator('a[href="#event-report"],#event-report').count(), 0);
  assert.deepEqual(state.writes, []);
}

async function publish({ page, state, picture }) {
  const review = page.locator("#event-overview");
  await button(review, "发布活动").click();
  await button(review, "再检查一下").click();
  assert.deepEqual(state.writes, []);
  await button(review, "发布活动").click();
  await picture("publish-confirm", "#event-overview", "center");
  await button(review, "确认发布").click();
  const invitation = page.getByRole("dialog", { name: "发邀请" });
  await invitation.waitFor();
  assert.deepEqual(state.writes, ["POST " + state.base + "/publish"]);
  await picture("published", "#event-invite");
  await invitationPoster(page, picture);
  await button(invitation, "关闭").click();
  await settingsPage(page, "report");
  const report = page.locator("#event-report");
  await text(report, "签到人数").waitFor();
  assert.equal(await report.getByText("有帮助比例").count(), 0);
  await picture("zero-attendance", "#event-report");
}

async function invitationPoster(page, picture) {
  const invitation = page.locator("#event-invite");
  await button(invitation, "复制邀请码").waitFor();
  await button(invitation, "复制链接").waitFor();
  await button(invitation, "换一个邀请码").click();
  await button(invitation, "确认换码").click();
  await text(invitation, replacementCode).waitFor();
  await text(invitation, origin + "/e/" + replacementCode).waitFor();
  assert.equal(
    await link(page.locator(".org-poster"), "查看邀请页").getAttribute("href"),
    "/e/" + replacementCode,
  );
  await button(page.locator(".org-poster"), "海报与二维码").click();
  const poster = page.getByRole("dialog", { name: "活动海报" });
  await link(poster, "下载图片").waitFor();
  await poster.locator("img").evaluate((node) => node.decode());
  assert.deepEqual(
    await poster.locator("img").evaluate((node) => [node.naturalWidth, node.naturalHeight]),
    [1080, 1920],
  );
  await picture("invitation-poster");
  await button(poster, "关闭").click();
}

async function retry({ page, state, picture }) {
  const denied = text(page, "活动不存在或你没有管理权限");
  await denied.waitFor();
  assert.equal(await page.locator("#event-setup").count(), 0);
  await picture("denied");
  state.denied = false;
  await button(denied.locator(".."), "重新读取").click();
  const setup = await expandSetup(page);
  state.unavailable = true;
  await button(setup, "刷新设置").click();
  const problem = page.getByRole("alert").filter({ hasText: "暂时无法读取现场设置，请稍后重试" });
  await problem.waitFor();
  await picture("setup-failure", "#event-overview");
  state.unavailable = false;
  await button(problem, "重新核对板块").click();
  await expandSetup(page);
  await setup.locator('.org-availability a[data-open="true"]').first().waitFor();
  await picture("entrances-recovered", "#event-setup");
  assert.deepEqual(state.writes, []);
}

async function assistant({ page, state, picture }) {
  const panel = page.locator("#event-assistant");
  await settingsPage(page, "assistant");
  const capability = (key) =>
    panel.getByRole("switch", {
      name: state.settings.capabilities.find(({ name }) => name === key).label,
      exact: true,
    });
  const teams = capability("activity.teams");
  const introduce = capability("people.introduce");
  await teams.waitFor();
  assert(await teams.isDisabled());
  assert(await capability("event.info").isChecked());
  assert(!(await introduce.isChecked()));
  await panel.getByLabel("助手名称").fill("纸桥助手");
  await panel.getByLabel("本场补充说明").fill("提醒大家在一楼取材料，先两人一组。");
  await introduce.check();
  await button(panel, "保存助手设置").click();
  await text(panel, "已保存助手设置。").waitFor();
  const config = state.settings.assistants[0];
  assert.equal(config.version, 1);
  assert.equal(config.name, "纸桥助手");
  assert.deepEqual(config.capabilities, ["event.info", "people.introduce"]);
  assert.equal(await introduce.isChecked(), true);
  assert.equal(await panel.getByLabel("助手名称").inputValue(), config.name);
  await picture("assistant", "#event-assistant");
  await picture(
    "assistant-permissions",
    "#event-assistant .org-capabilities:first-of-type",
    "center",
  );
}

async function report({ page, state, picture }) {
  const panel = page.locator("#event-report");
  await settingsPage(page, "report");
  await text(panel, "少于 5").waitFor();
  await text(panel, "部分统计暂时不可用").waitFor();
  assert.equal(await panel.getByText("有帮助比例").count(), 0);
  await picture("protected-report", "#event-report");
  const download = button(panel, "导出签到");
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  assert.equal(file.suggestedFilename(), "签到.csv");
  const csv = await readFile(await file.path(), "utf8");
  assert.match(csv, /姓名,签到时间,方式,到场状态,班级,报名答卷/);
  assert.match(csv, /扫码,已到场,设计一班/);
  await panel.getByText(/已请求下载签到.csv/).waitFor();
  await picture("download", "#event-report [role=status]", "center");
  state.exportError = 410;
  await download.click();
  await text(panel, "这场活动的明细已到期，只能查看汇总").waitFor();
  assert.equal(await download.count(), 0);
  await text(panel, "少于 5").waitFor();
  await picture("expired", "#event-report");
  state.exportError = 403;
  await settingsPage(page, "report");
  await download.click();
  await text(panel, "管理权限已撤销，不能查看或导出活动数据").waitFor();
  assert.equal(await panel.locator(".org-report").count(), 0);
  assert.equal(await download.count(), 0);
  await picture("revoked", "#event-report");
  await file.delete();
}

async function finish({ page, state, picture }) {
  await settingsPage(page, "end");
  const actions = page.getByRole("dialog");
  await picture("confirm-end", ".console-sheet", "center");
  await button(actions, "确认结束活动").click();
  await link(page.locator(".console-hero"), "发回顾").waitFor();
  await expandSetup(page);
  assert.equal(await page.locator('.org-availability a[href="#event-entries"]').count(), 0);
  await picture("ended", "#event-top");
  await openTab(page, "现场");
  assert.equal(await page.getByRole("combobox", { name: "指定活动步骤" }).count(), 0);
  await page.locator('a[href="#event-steps"]').click();
  await page.locator(".org-timeline li[aria-current=step]").waitFor();
  assert.equal(await page.locator("#event-timeline select").count(), 0);
  await openTab(page, "设置");
  assert.equal(
    await page.locator('a[href^="#event-change-"], a[href="#event-assistant"]').count(),
    0,
  );
  await page.locator('a[href="#event-questions"]').click();
  await text(page, "活动已结束，报名题不再开放填写。").waitFor();
  await settingsPage(page, "duplicate");
  await button(actions, "确认复制活动").click();
  await button(actions, "继续上次复制").waitFor();
  await picture("copy-retry", ".console-sheet", "center");
  await button(actions, "继续上次复制").click();
  await button(actions, "继续上次复制").waitFor();
  assert.equal(state.copies.length, 2);
  assert.equal(state.copies[0], state.copies[1]);
}

async function exercise(ctx) {
  const { state, page } = ctx;
  state.denied = state.template === "hackathon";
  await page.goto(origin + "/organizer/" + state.event.id);
  if (state.denied) await retry(ctx);
  await overview(ctx);
  switch (state.template) {
    case "academic":
    case "custom":
      return checkDraft(ctx);
    case "forum":
      return publish(ctx);
    case "academy":
      return report(ctx);
    case "casual":
      await periods(ctx);
      await editTime(ctx);
      await assistant(ctx);
      await finish(ctx);
  }
}

function checkResponses(state, errors) {
  const requests = state.test.requests;
  assert(requests.some((entry) => entry.signed && entry.path === state.base));
  assert.deepEqual(
    requests.filter((entry) => entry.status >= 400),
    [],
  );
  // Chrome 可能为一次预期拒绝输出一条资源错误，其他页面或接口异常都应中止。
  const remaining = [...state.codes];
  for (const message of errors) {
    const status = message.match(/^控制台错误 Failed to load resource:.*\b(403|404|410|503)\b/);
    const index = status ? remaining.indexOf(Number(status[1])) : -1;
    assert(index >= 0, message);
    remaining.splice(index, 1);
  }
}

async function captureCase(browser, fixtures, viewport, folder, images, template) {
  const state = await managementCase(template);
  fixtures.use(state.test);
  const { page, errors } = await reviewPage(browser, viewport, {
    when: state.test.event.home.as_of,
    signed: true,
  });
  const exceptions = [];
  try {
    await page.route(origin + "/api/**", async (route) => {
      try {
        await managementRoute(state, route);
      } catch (error) {
        exceptions.push(error);
        await route.abort();
      }
    });
    await exercise({ page, state, picture: photographer(page, images, folder) });
    if (exceptions.length) throw exceptions[0];
    checkResponses(state, errors);
    return { template, writes: state.writes, expectedErrors: state.codes };
  } catch (error) {
    console.error("主办台检查失败", template, viewport.width, errors);
    console.error(state.test.requests.filter((entry) => entry.status >= 400));
    throw exceptions[0] ?? error;
  } finally {
    await page.close();
  }
}

export async function reviewManagement(browser, fixtures, viewport, folder) {
  const images = [];
  const scenarios = [];
  for (const template of Object.keys(themes)) {
    scenarios.push(await captureCase(browser, fixtures, viewport, folder, images, template));
  }
  assert.equal(new Set(images).size, images.length);
  return {
    source: "本机主办台产品页面、虚构活动和模拟接口，未连接真实数据或模型",
    viewport,
    scenarios,
    images,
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
        const result = await reviewManagement(browser, fixtures, viewport, folder);
        await writeFile(
          join(folder, "management-" + viewport.width + ".json"),
          JSON.stringify(result, null, 2) + "\n",
        );
        console.info("主办台", viewport.width, result.images.length);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run();
