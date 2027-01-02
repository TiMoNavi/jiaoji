import { chromium } from "playwright";
import assert from "node:assert/strict";
import { origin, setup, finish } from "./backend.mjs";

// 只验证纯虚构的两页，其他模板用构建清单核对路由。
async function check(browser, width) {
  const test = await setup(browser, { width, height: width === 390 ? 844 : 900 });
  const { page } = test;
  try {
    const previews = await page.goto(origin + "/dev/people");
    assert.equal(previews?.status(), 200);
    await page.getByRole("heading", { name: "找人对话预览（虚构数据）" }).waitFor();
    const buttons = page.getByRole("group", { name: "下一步" }).first().getByRole("button");
    const first = buttons.first();
    const content = await first.innerText();
    await first.click();
    await page.locator("main > p").filter({ hasText: content }).last().waitFor();
    const system = await page.goto(origin + "/dev/ui");
    assert.equal(system?.status(), 200);
    await page.getByRole("heading", { name: "基础组件" }).waitFor();
    const link = page.locator('a[href="#components"]').first();
    if (await link.isVisible()) await link.click();
    assert.equal(new URL(page.url()).origin, origin);
    console.info("ok", width, "people and design previews");
  } finally {
    await finish(test);
  }
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
try {
  for (const width of [390, 1440]) await check(browser, width);
} finally {
  await browser.close();
}
