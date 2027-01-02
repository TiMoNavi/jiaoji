import { chromium } from "playwright";
import assert from "node:assert/strict";
import { setup, origin, mockBackend, finish } from "./backend.mjs";

function scriptReport(page) {
  const inspected = [];
  page.on("response", (response) => {
    if (response.request().resourceType() !== "script" || !response.ok()) return;
    inspected.push(
      response
        .text()
        .then((t) => t.includes("ui-as-side__history-row"))
        .catch(() => false),
    );
  });
  return async () => (await Promise.all(inspected.splice(0))).some(Boolean);
}

async function visitor(page, loaded) {
  await page.goto(origin + "/e/MAP234");
  await page.getByRole("tablist", { name: "活动内容" }).waitFor();
  assert.equal(await page.locator(".ui-as-app").count(), 0);
  assert.equal(await loaded(), false, "访客不应下载工作台导航");
}

async function member(page, width, loaded) {
  await page
    .context()
    .addCookies([{ name: "jiaoji_session", value: "example-active", url: origin }]);
  await page.reload();
  await page.locator(".ui-as-app").first().waitFor();
  assert.equal(await loaded(), true, "已入场成员需要工作台");
  await page.getByRole("tab", { name: "现场", exact: true }).click();
  await page.getByText("东门签到", { exact: true }).first().waitFor();
  if (width === 390) await page.getByRole("button", { name: "Open sidebar", exact: true }).click();
  await page.getByRole("button", { name: "打开个人主页", exact: true }).click();
  await page.waitForURL(origin + "/me");
  await page.getByText("主页未发布", { exact: false }).first().waitFor();
}

async function exercise(browser, width) {
  const test = await setup(browser, { width, height: width === 390 ? 844 : 900 });
  const { page } = test;
  try {
    await visitor(page, scriptReport(page));
    await member(page, width, scriptReport(page));
    await page.context().clearCookies();
    await visitor(page, scriptReport(page));
    console.info("ok", width, "visitor, member, return, signed out");
  } finally {
    await finish(test);
  }
}

const mock = await mockBackend();
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
try {
  for (const width of [390, 1440]) await exercise(browser, width);
} finally {
  await browser.close();
  mock.close();
}
