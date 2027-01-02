// node --import tsx apps/app/test/pages/phase3/scenes/run.mjs <仓库外目录> [02|05|06|all] [390|1440|both]
// 浏览器接口测试，使用真实产品页面和虚构账号。只模拟登录回调、业务接口和时间推进。没有 AI 回复。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { openFixtures } from "../backend.mjs";
import { outputFolder, viewports } from "../capture.mjs";
import { film } from "./browser.mjs";

const stories = {
  "02": () => import("./admission.mjs"),
  "05": () => import("./onsite.mjs"),
  "06": () => import("./contest.mjs"),
};
const [directory, which = "all", size = "both"] = process.argv.slice(2);
assert(which === "all" || Object.hasOwn(stories, which));
const widths = viewports.filter((item) => size === "both" || size === String(item.width));
assert(widths.length, "屏宽仅支持 390、1440 或 both");
const folder = await outputFolder(directory);
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  args: ["--host-resolver-rules=MAP event.jiaoji.test ~NOTFOUND"],
});
try {
  const fixtures = await openFixtures(browser);
  try {
    for (const key of which === "all" ? Object.keys(stories) : [which]) {
      const story = await stories[key]();
      for (const viewport of widths) {
        const state = await story.prepare();
        const scope = { browser, fixtures, folder, state, viewport };
        const result = await film(scope, story);
        console.info("浏览器接口测试 · 虚构数据 · 不含模型回复", result);
      }
    }
  } finally {
    fixtures.close();
  }
} finally {
  await browser.close();
}
