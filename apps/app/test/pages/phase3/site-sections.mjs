// PAGE_TEST_EXAMPLE=1 node --import tsx apps/app/test/pages/phase3/site-sections.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { origin } from "./backend.mjs";
import { outputFolder, viewports } from "./capture.mjs";
import { active, button, publicSite, sceneRecord } from "./site-layout.mjs";
import {
  discussionSample,
  footerSample,
  peopleSample,
  profileSample,
  recommendationSample,
} from "./site-interactions.mjs";

async function playback(page, paused) {
  await page.waitForFunction((stopped) => {
    const tracks = Array.from(document.querySelectorAll("#top .hero-lane-track"));
    const animations = tracks.flatMap((track) => track.getAnimations());
    if (
      !animations.length ||
      document.documentElement.dataset.motion !== (stopped ? "paused" : "running")
    )
      return false;
    return stopped
      ? animations.every((a) => a.playState === "paused")
      : animations.some((a) => a.playState === "running");
  }, paused);
}

async function start(context) {
  const { page } = context;
  await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
  const home = await active(page, "top");
  await playback(page, true);
  const setting = button(page, "已按系统设置减少动画");
  assert(await setting.isDisabled());
  assert.equal(await setting.getAttribute("aria-pressed"), "true");
  assert.equal(await home.locator("img").count(), 0);
  await home.getByText("活动场景示例", { exact: true }).waitFor();
  for (const path of ["/organizer/new", "/go"])
    await home.locator('a[href="' + path + '"]').waitFor();
  await page.keyboard.press("Tab");
  await page.locator(".skip-link:focus-visible").waitFor();
  await page.keyboard.press("Enter");
  await active(page, "people");
}

async function manualMotion(context) {
  const { page, viewport } = context;
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await playback(page, false);
  const stop = button(page, "暂停页面动画");
  if (viewport.width === 390) await stop.tap();
  else {
    await page.mouse.move(350, 200);
    await page.locator('.presentation-shell[data-pointer="true"]').waitFor();
    await stop.press("Space");
  }
  await playback(page, true);
  const resume = button(page, "播放页面动画");
  assert.equal(await resume.getAttribute("aria-pressed"), "true");
  await page.waitForFunction(
    () => Number(getComputedStyle(document.querySelector("#top .hero-actions")).opacity) >= 0.99,
  );
  await sceneRecord(context, "top", "页面动效手动暂停 · 活动场景示例");
  await resume.click();
  await playback(page, false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await playback(page, true);
  assert(await button(page, "已按系统设置减少动画").isDisabled());
}

async function navigation(context) {
  const { page, viewport } = context;
  if (viewport.width === 390) {
    await button(page, "打开导航").tap();
    await page
      .getByRole("navigation", { name: "首页导航" })
      .getByRole("link", { name: "同场伙伴" })
      .tap();
    await active(page, "people");
    await button(page, "打开导航").waitFor();
  } else {
    await button(page, "前往第 2 页：同场伙伴").click();
    await active(page, "people");
    assert.equal(await button(page, "前往第 2 页：同场伙伴").getAttribute("aria-current"), "step");
  }
  await page.getByRole("link", { name: "交集首页", exact: true }).click();
  await active(page, "top");
}

const steps = [
  ["系统减少动效与键盘跳到正文", start],
  ["伙伴列表、资料与仅本地兴趣标记", peopleSample],
  ["虚构资料切换、可见范围与确认演示", profileSample],
  ["方向键连续换人、默认头像、示例推荐理由", recommendationSample],
  ["虚构伙伴讨论、本页消息与模拟加入", discussionSample],
  ["页尾邀请、活动入口与首尾翻页", footerSample],
  ["随动、手动暂停与恢复、切换系统设置", manualMotion],
  ["导航进入章节与返回首页", navigation],
];

export async function reviewSiteSections(browser, viewport, folder) {
  const context = await publicSite(browser, viewport, folder);
  const { page, errors, records, checks } = context;
  try {
    for (const [title, run] of steps) {
      console.info("官网检查", viewport.width, title);
      await run(context);
      assert.equal(errors.length, 0, "出现公开页面异常或试图访问未获准的资源");
      checks.push(title);
    }
    return {
      source:
        "本机公开站，虚构人物和演示样例，未登录。画像与推荐仅展示页面结构，未调用模型，不作为模型输出证明。",
      viewport,
      records,
      checks,
    };
  } finally {
    await page.close();
  }
}

async function run() {
  const [directory, width = "both"] = process.argv.slice(2);
  assert.equal(process.env.PAGE_TEST_EXAMPLE, "1", "请设置 PAGE_TEST_EXAMPLE=1 后再运行");
  assert(["390", "1440", "both"].includes(width));
  const folder = await outputFolder(directory);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    for (const viewport of viewports) {
      if (width !== "both" && viewport.width !== Number(width)) continue;
      const result = await reviewSiteSections(browser, viewport, folder);
      await writeFile(
        join(folder, "site-sections-" + viewport.width + ".json"),
        JSON.stringify(result, null, 2) + "\n",
      );
      console.info("官网章节通过", viewport.width, result.checks.length, result.records.length);
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run();
