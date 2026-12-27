// node --import tsx apps/app/test/pages/phase3/management.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { openFixtures, origin } from "./backend.mjs";
import { outputFolder, reviewPage, shot, viewports } from "./capture.mjs";
import {
  managementCase,
  managementRoute,
  replacementCode,
  themes,
} from "./management-fixtures.mjs";

const button = (root, name) => root.getByRole("button", { name, exact: true });
const link = (root, name) => root.getByRole("link", { name, exact: true });
const text = (root, value) => root.getByText(value, { exact: true });

async function checkLabels(page) {
  const labels =
    ".ap-share-code span, .org-poster strong, .ap-settings-nav a, #event-registration .ap-pill," +
    ":is(#event-invite, #event-report, #event-actions) button";
  const wrapped = await page.locator(labels).evaluateAll(async (nodes) => {
    await document.fonts.ready;
    return nodes.flatMap((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const tall =
        range.getBoundingClientRect().height > parseFloat(getComputedStyle(node).fontSize) * 1.65;
      const clipped = node.clientWidth && node.scrollWidth > node.clientWidth + 1;
      return tall || clipped ? [node.textContent] : [];
    });
  });
  assert.deepEqual(wrapped, [], "邀请码或操作标签换行、截断");
}

function photographer(page, images, folder) {
  return async (name, selector, block = "start") => {
    if (selector) {
      const area = page.locator(selector);
      await area.waitFor();
      await area.evaluate((node, position) => {
        node.scrollIntoView({ block: position, behavior: "instant" });
      }, block);
    }
    const overflow = await page
      .locator(".org-next,.org-availability,.org-period,.org-report,.org-timeline,.ap-share-code")
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
          .map((node) => node.className),
      );
    assert.deepEqual(overflow, [], name + " 内容超宽");
    await checkLabels(page);
    images.push(await shot(page, folder, "management-" + name));
  };
}

async function overview({ page, state, picture }) {
  const { event, template, plan, setup } = state;
  await text(page.locator("#event-top"), event.info.title).waitFor();
  await button(page.locator("#event-setup"), "刷新设置").waitFor();
  const stage = event.status === "draft" ? "草稿" : "进行中";
  await text(page, themes[template][0] + " · " + stage).waitFor();
  const periods = page.locator(".org-timeline > li > b");
  await periods.last().waitFor();
  assert.deepEqual(
    await periods.allTextContents(),
    plan.phases.map((period) => period.label),
  );
  const opened =
    setup.activities.filter((item) => item.open).length + Number(event.settings.plaza.enabled);
  const links = page.locator(".org-availability a");
  assert.equal(await links.count(), 8);
  assert.equal(await page.locator('.org-availability a[data-open="true"]').count(), opened);
  assert.equal(await page.locator('.org-availability a[data-open="false"]').count(), 8 - opened);
  if (event.status === "published")
    await button(page.locator("#event-report"), "导出签到").waitFor();
  await picture(template, "#event-top");
}

async function checkDraft({ page, state }) {
  const review = page.locator(".org-next");
  assert.equal(await button(review, "发布活动").count(), 0);
  assert.equal(await page.locator("#event-report").count(), 0);
  if (state.template === "custom") {
    await text(review, "管理员可以完善设置，发布需要创建者本人确认。").waitFor();
    assert.equal(await page.locator("#event-actions").count(), 0);
  } else {
    const issue = review.getByRole("link", { name: /请填写简介、地点/ });
    assert.equal(await issue.getAttribute("href"), "#event-edit");
    await issue.click();
    await button(page.locator("#event-edit"), "收起编辑").waitFor();
  }
  assert.deepEqual(state.writes, []);
}

async function publish({ page, state, picture }) {
  const review = page.locator(".org-next");
  await button(review, "发布活动").click();
  await button(review, "再检查一下").click();
  assert.deepEqual(state.writes, []);
  await button(review, "发布活动").click();
  await picture("publish-confirm", ".org-next", "center");
  await button(review, "确认发布").click();
  await link(review, "邀请参加者").waitFor();
  assert.deepEqual(state.writes, ["POST " + state.base + "/publish"]);
  await button(page.locator("#event-setup"), "刷新设置").waitFor();
  await picture("published", "#event-top");
  const report = page.locator("#event-report");
  await text(report, "签到人数").waitFor();
  assert.equal(await report.getByText("有帮助比例").count(), 0);
  await picture("zero-attendance", "#event-report");
  await link(review, "邀请参加者").click();
  await invitationPoster(page, picture);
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
  const setup = page.locator("#event-setup");
  await button(setup, "刷新设置").waitFor();
  state.unavailable = true;
  await button(setup, "刷新设置").click();
  await text(setup, "暂时无法读取现场设置，请稍后重试").waitFor();
  await picture("setup-failure", "#event-setup");
  state.unavailable = false;
  await button(setup, "重试").click();
  await button(setup, "刷新设置").waitFor();
  await setup.locator('.org-availability a[data-open="true"]').first().waitFor();
  await picture("entrances-recovered", "#event-setup");
  assert.deepEqual(state.writes, []);
}

async function periods({ page, state, picture }) {
  const panel = page.locator("#event-timeline");
  const selected = panel.locator('li[aria-current="step"] > b');
  await link(page.locator(".ap-settings-nav"), "活动时段").click();
  assert.equal(await selected.innerText(), "破冰");
  await picture("timeline", "#event-timeline");
  await panel.getByLabel("指定时段").selectOption("group");
  await button(panel, "手动切到玩").click();
  await button(panel, "恢复自动").waitFor();
  assert.equal(state.plan.manual_phase, "group");
  assert.equal(await selected.innerText(), "玩");
  await picture("manual-phase", "#event-timeline .org-row.org-inputs", "center");
  await button(panel, "恢复自动").click();
  await text(panel, "已恢复自动切换。").waitFor();
  assert.equal(state.plan.manual_phase, null);
  assert.equal(await selected.innerText(), "破冰");
  await picture("automatic-phase", "#event-timeline .org-row.org-inputs", "center");
}

async function editTime({ page, state, picture }) {
  const panel = page.locator("#event-timeline");
  await button(panel, "编辑时间线").click();
  const times = panel.locator('.org-period input[type="datetime-local"]');
  const before = await times.nth(1).inputValue();
  const zone = panel.getByLabel("活动时区");
  await zone.selectOption("UTC");
  assert.notEqual(await times.nth(1).inputValue(), before);
  await zone.selectOption("Asia/Shanghai");
  assert.equal(await times.nth(1).inputValue(), before);
  const revision = state.plan.revision;
  await times.nth(1).fill(await times.nth(3).inputValue());
  await button(panel, "保存时间线").click();
  await panel.getByRole("alert").filter({ hasText: "不能重叠" }).waitFor();
  assert.equal(state.plan.revision, revision);
  const original = structuredClone(state.plan.phases[3]);
  await times.nth(1).fill("2031-09-16T11:40");
  await times.nth(2).fill("2031-09-16T11:40");
  await panel.locator(".org-period").nth(2).getByLabel("名称").fill("合作造桥");
  await picture("time-editor", "#event-timeline .org-period:nth-of-type(3)", "center");
  await button(panel, "保存时间线").click();
  await text(panel, "时间线已保存。").waitFor();
  assert.equal(state.plan.revision, revision + 1);
  assert.equal(state.plan.phases[1].until, "2031-09-16T03:40:00.000Z");
  assert.equal(state.plan.phases[1].until, state.plan.phases[2].starts_at);
  assert.equal(state.plan.phases[2].label, "合作造桥");
  assert.deepEqual(state.plan.phases[3], original);
  await picture("time-saved", "#event-timeline");
}

async function assistant({ page, state, picture }) {
  const panel = page.locator("#event-assistant");
  await link(page.locator(".ap-settings-nav"), "活动助手").click();
  const options = panel.getByRole("checkbox");
  await options.last().waitFor();
  assert.equal(await options.nth(2).isEnabled(), false);
  await panel.getByLabel("助手名称").fill("纸桥助手");
  await panel.getByLabel("本场补充说明").fill("提醒大家在一楼取材料，先两人一组。");
  await options.last().check();
  await button(panel, "保存助手设置").click();
  await text(panel, "已保存助手设置。").waitFor();
  const config = state.settings.assistants[0];
  assert.equal(config.version, 1);
  assert.equal(config.name, "纸桥助手");
  assert.deepEqual(config.capabilities, ["event.info", "people.introduce"]);
  assert.equal(await options.last().isChecked(), true);
  assert.equal(await panel.getByLabel("助手名称").inputValue(), config.name);
  await picture("assistant", "#event-assistant");
  await picture("assistant-permissions", "#event-assistant .org-capabilities", "center");
}

async function report({ page, state, picture }) {
  const panel = page.locator("#event-report");
  await link(page.locator(".ap-settings-nav"), "数据与导出").click();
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
  await button(panel, "刷新数据").click();
  await download.click();
  await text(panel, "管理权限已撤销，不能查看或导出活动数据").waitFor();
  assert.equal(await panel.locator(".org-report").count(), 0);
  assert.equal(await download.count(), 0);
  await picture("revoked", "#event-report");
  await file.delete();
}

async function finish({ page, state, picture }) {
  const actions = page.locator("#event-actions");
  await button(actions, "结束活动").click();
  await picture("confirm-end", "#event-actions", "center");
  await button(actions, "确认结束活动").click();
  await link(page.locator(".org-next"), "查看活动复盘").waitFor();
  await text(page, "活动已结束，报名题不再开放填写。").waitFor();
  await page.locator(".org-timeline li[aria-current=step]").waitFor();
  await button(page.locator("#event-setup"), "刷新设置").waitFor();
  assert.equal(
    await page.locator("#event-timeline select,#event-edit,#event-assistant").count(),
    0,
  );
  assert.equal(await page.locator(".org-availability a[href]").count(), 0);
  await picture("ended", "#event-top");
  await button(actions, "复制活动").click();
  await button(actions, "确认复制活动").click();
  await button(actions, "继续上次复制").waitFor();
  await picture("copy-retry", "#event-actions", "center");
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
