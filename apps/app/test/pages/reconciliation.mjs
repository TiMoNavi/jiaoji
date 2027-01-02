// PAGE_TEST_PORT 要指向本机被测 Next。只用虚构数据，所有 API 由本脚本拦截。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { setup, finish, origin } from "./backend.mjs";
import { eventId } from "./fixtures.mjs";
import { openTab } from "./organizer-navigation.mjs";
import { attachSample, pagePath, roster } from "./enrollment-backend.mjs";

const reports = origin + "/api/reports/events/" + eventId;
const button = (scope, name) => scope.getByRole("button", { name, exact: true });

function summary(name) {
  return {
    sections: [
      { title: "见面反馈", metrics: [{ label: "有帮助比例", value: name }] },
      { title: "活动评价", metrics: [{ label: "分档人数", value: "少于 5" }] },
    ],
    tables: ["报名表", "签到 2"],
  };
}

function preview(route) {
  return route.fulfill({
    json: {
      columns: ["姓名", "班级"],
      sample: [["虚构云", "体验一班"]],
      suggested: { 姓名: "name", 班级: "class_name" },
      total: 1,
    },
  });
}

async function simulate(page) {
  const fixture = { status: 200, downloads: [], value: "50%", hold: null };
  await attachSample(page);
  await page.route(origin + "/api" + roster + "/preview", preview);
  await page.route(reports + "**", async (route) => {
    const table = new URL(route.request().url()).searchParams.get("table");
    if (table) fixture.downloads.push(table);
    const status = fixture.status;
    if (status !== 200)
      return route.fulfill({
        status,
        json: {
          error: {
            code: status === 403 ? "forbidden" : status === 410 ? "gone" : "unavailable",
            message:
              status === 403
                ? "管理权限已撤销"
                : status === 410
                  ? "活动资料已到期"
                  : "数据暂不可用，请稍后重试",
          },
        },
      });
    if (table)
      return route.fulfill({
        contentType: "text/csv; charset=utf-8",
        body: "\uFEFF姓名,班级\r\n虚构云,体验一班",
      });
    const json = summary(fixture.value);
    const hold = fixture.hold;
    hold?.received.resolve();
    if (hold) await hold.next.promise;
    await route.fulfill({ json });
    hold?.sent.resolve();
  });
  return fixture;
}

async function mapping(page) {
  const card = page.locator("#event-roster");
  const file = {
    name: "示例.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("姓名,班级\n虚构云,体验一班"),
  };
  await card.locator("input[type=file]").setInputFiles(file);
  const group = card.locator("label").filter({ hasText: "班级" }).locator("select").last();
  assert.equal(await group.inputValue(), "class_name");
  await group.selectOption("");
  await group.selectOption("class_name");
}

async function download(page, fixture) {
  const card = page.locator("#event-members");
  fixture.status = 503;
  await button(card, "导出名单").click();
  await card.getByRole("alert").filter({ hasText: "重试" }).waitFor();
  assert.deepEqual(fixture.downloads, ["报名名单"]);
  fixture.status = 200;
  const start = page.waitForEvent("download");
  await button(card, "导出名单").click();
  const saved = await start;
  assert.match(saved.suggestedFilename(), /-报名名单\.csv$/);
  assert.equal(await saved.failure(), null);
  const chunks = [];
  for await (const chunk of await saved.createReadStream()) chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString("utf8"), "\uFEFF姓名,班级\r\n虚构云,体验一班");
  await saved.delete();
}

async function refresh(card, fixture) {
  const hold = {
    received: Promise.withResolvers(),
    next: Promise.withResolvers(),
    sent: Promise.withResolvers(),
  };
  fixture.value = "61%";
  fixture.hold = hold;
  await button(card, "刷新数据").click();
  await hold.received.promise;
  assert.match(await card.innerText(), /50%/);
  assert.doesNotMatch(await card.innerText(), /61%/);
  fixture.hold = null;
  fixture.value = "75%";
  await button(card, "刷新数据").click();
  await card.getByText(/75%/).waitFor();
  assert.doesNotMatch(await card.innerText(), /50%|61%/);
  hold.next.resolve();
  await hold.sent.promise;
  await card.getByText(/75%/).waitFor();
  assert.doesNotMatch(await card.innerText(), /61%/);
}

async function expired(page, card, fixture) {
  fixture.status = 410;
  await button(card, "导出签到 2").click();
  await card.getByRole("alert").filter({ hasText: "到期" }).waitFor();
  assert.match(await card.innerText(), /75%/);
  assert.equal(await button(card, "导出报名表").count(), 0);
  fixture.status = 403;
  await button(card, "刷新数据").click();
  await card.getByRole("alert").filter({ hasText: "权限" }).waitFor();
  assert.doesNotMatch(await card.innerText(), /75%/);
  assert.equal(await card.getByRole("button", { name: /^导出/ }).count(), 0);
  fixture.status = 200;
  await button(card, "重试").click();
  await card.getByText(/75%/).waitFor();
  assert.equal(await card.getByRole("button", { name: /^导出/ }).count(), 0);
  // 过期后同一面板始终只显示汇总。另开一次未到期的报告，核对导出时失权。
  await openTab(page, "设置");
  await page.locator('a[href="#event-report"]').click();
  await card.getByText(/75%/).waitFor();
  fixture.status = 403;
  await button(card, "导出报名表").click();
  await card.getByRole("alert").filter({ hasText: "权限" }).waitFor();
  assert.doesNotMatch(await card.innerText(), /75%/);
  assert.equal(await card.getByRole("button", { name: /^导出/ }).count(), 0);
}

async function run(browser, width) {
  const test = await setup(browser, { width, height: width === 390 ? 844 : 900 });
  const { page } = test;
  try {
    const data = await simulate(page);
    await page.goto(origin + pagePath + "#event-roster");
    await mapping(page);
    await openTab(page, "报名的人");
    await download(page, data);
    await openTab(page, "设置");
    await page.locator('a[href="#event-report"]').click();
    const card = page.locator("#event-report");
    await card.getByText(/50%/).waitFor();
    assert.match(await card.innerText(), /少于 5/);
    await refresh(card, data);
    await expired(page, card, data);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    console.info("ok", width, "班级、对账下载、迟到响应、过期、撤权与重试");
  } finally {
    await finish(test);
  }
}

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  headless: true,
});
try {
  for (const width of [390, 1440]) await run(browser, width);
} finally {
  await browser.close();
}
