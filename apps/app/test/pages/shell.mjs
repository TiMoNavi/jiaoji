import { chromium } from "playwright";
import assert from "node:assert/strict";
import { setup, origin, mockBackend, finish } from "./backend.mjs";
import { me } from "./fixtures.mjs";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const frame = (page) => page.locator(".ui-as-app").first();

async function history(page) {
  const old = page.locator(".ui-as-side__history-row").getByText("上一份画册", { exact: true });
  await old.click();
  await page.locator("main").getByText("纸张和印刷的旧记录", { exact: true }).first().waitFor();
  const active = await page.evaluate(
    (scope) => JSON.parse(localStorage.getItem("jiaoji-agent:profile:" + scope)),
    me.id,
  );
  assert.equal(active.conversationId, "old");
}

async function drawer(page) {
  await button(page, "Open sidebar").click();
  await page.locator(".ui-as-app[data-drawer] .ui-as-side:not([inert])").waitFor();
  assert.equal(await page.locator(".ui-as-main").getAttribute("inert"), "");
  await page.keyboard.press("Escape");
  await page.locator(".ui-as-app:not([data-drawer])").waitFor();
  assert.equal(await page.locator(".ui-as-main").getAttribute("inert"), null);
  await button(page, "Open 我的画像").click();
  await page.locator(".ui-as-panel:not([inert])").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".ui-as-panel[inert]").waitFor({ state: "attached" });
  await button(page, "Open sidebar").click();
}

async function resize(page) {
  const edge = page.getByRole("separator", { name: "Resize sidebar" });
  const width = async () => Number(await edge.getAttribute("aria-valuenow"));
  assert.equal(await width(), 252);
  await edge.press("ArrowRight");
  assert.equal(await width(), 268);
  const box = await edge.boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 26, y, { steps: 5 });
  await page.mouse.up();
  assert.equal(await width(), 294);
  await edge.dblclick();
  assert.equal(await width(), 252);
  await page.locator('.ui-as-panel__head > button[aria-label="Close 我的画像"]').click();
  await button(page, "Open 我的画像").click();
  await page.locator(".ui-as-panel:not([inert])").waitFor();
}

async function search(page) {
  const searchButton = page.locator(".ui-as-side__search");
  await page.locator(".ui-as-side__history-row button").first().focus();
  await page.keyboard.press("Control+k");
  await page.locator('[role="combobox"]:focus').waitFor();
  await page.keyboard.press("Escape");
  await page.locator('.ui-as-side__search[aria-expanded="false"]').waitFor({ state: "attached" });
  assert.equal(await searchButton.getAttribute("aria-expanded"), "false");
}

async function exercise(browser, viewport) {
  const test = await setup(browser, viewport);
  const { page } = test;
  test.threads.set("old", "profile");
  await page.addInitScript((scope) => {
    const meta = { id: "old", module: "profile", title: "上一份画册", updatedAt: 1 };
    const state = {
      conversationId: "old",
      entries: [{ id: 1, kind: "me", text: "纸张和印刷的旧记录" }],
      round: 1,
    };
    localStorage.setItem("jiaoji-agent-history:" + scope, JSON.stringify([meta]));
    localStorage.setItem("jiaoji-agent-thread:old", JSON.stringify(state));
  }, me.id);
  await page.goto(origin + "/chat");
  await frame(page).waitFor();
  await page.getByText("先聊聊你做过的地图", { exact: false }).first().waitFor();
  if (viewport.width === 390) await drawer(page);
  else await resize(page);
  console.info(viewport.width, "panes");
  await search(page);
  console.info(viewport.width, "search");
  if (viewport.width === 390) {
    await page.locator(".ui-as-side[inert]").waitFor({ state: "attached" });
    await button(page, "Open sidebar").click();
  }
  await history(page);
  await finish(test);
  console.info("ok", viewport.width, "history");
}

const server = await mockBackend();
try {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
    headless: true,
  });
  try {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      try {
        await exercise(browser, viewport);
      } catch (error) {
        console.error(
          viewport.width,
          error.message.slice(0, 550),
          error.stack
            .split("\n")
            .filter((line) => line.includes("shell.mjs"))
            .slice(-2),
        );
        process.exitCode = 1;
      }
    }
  } finally {
    await browser.close();
  }
} finally {
  server.close();
}
