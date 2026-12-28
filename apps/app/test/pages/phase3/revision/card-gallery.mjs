// node --import tsx apps/app/test/pages/phase3/revision/card-gallery.mjs <仓库外输出目录> <虚构材料目录> both
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { eventId } from "../../fixtures.mjs";
import { openFixtures } from "../backend.mjs";
import { outputFolder, viewports } from "../capture.mjs";
import { button, click, film } from "../scenes/browser.mjs";
import { site } from "../scenes/stage.mjs";
import { checkCard } from "./card-checks.mjs";
import { useCardSamples } from "./card-samples.mjs";
import { swipe } from "./dual.mjs";
import { findEvidence } from "./find-materials.mjs";
import { photos } from "./search-pages.mjs";
import { searchState } from "./search-state.mjs";

const [directory, input, size = "both"] = process.argv.slice(2);

async function openDeck(page, state) {
  await page.goto(site + state.event.route);
  await page.locator(".mh-features").waitFor();
  await page.locator(".mh-find:not(.mh-locked)").click();
  await page.waitForURL(site + "/discover?event=" + eventId + "&via=discover");
  const start = button(page, "开始看");
  await click(start);
  await start.waitFor({ state: "hidden" });
}

async function skipCard(page, previous) {
  if (!previous) return swipe(page, -1);
  const reaction = "/recommendations/" + previous.recommendation_id + "/reaction";
  const [response] = await Promise.all([
    page.waitForResponse((reply) => reply.url().endsWith(reaction)),
    swipe(page, -1),
  ]);
  assert(response.ok(), "上一张跳过结果没有保存");
}

async function collect({ state, open }, folder, reference) {
  const page = await open("member");
  const capture = photos(page, folder);
  const labels = ["card-rich", "card-stats", "card-interests"];
  await openDeck(page, state);
  for (const [index, person] of state.data.cards.entries()) {
    const sample = await checkCard(page, person, reference.get(person.id));
    assert(state.lookups.includes(person.recommendation_id));
    reference.set(person.id, sample);
    await capture(labels[index]);
    console.info(
      "通过",
      page.viewportSize().width,
      person.display_name,
      sample.width,
      sample.height,
      "文字行框",
      sample.rows.length,
    );
    await skipCard(page, state.data.cards[index - 1]);
  }
  await page.getByText("这一批看完了", { exact: true }).waitFor();
  // 产品保留撤回上一张的机会，三次左滑只会向本机接口提交前两次。
  assert.deepEqual(
    state.skips,
    state.data.cards.slice(0, 2).map((person) => person.id),
  );
  assert(!state.thread && !state.cloud && !state.application);
}

async function run() {
  const screens = viewports.filter((v) => size === "both" || String(v.width) === size);
  assert(
    screens.length && directory && input,
    "请指定仓库外输出目录、虚构材料目录，以及 390、1440 或 both",
  );
  const folder = await outputFolder(directory);
  const data = await findEvidence(input);
  const reference = new Map();
  const browser = await chromium.launch({
    channel: "chrome",
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of screens) {
        const state = await searchState(data);
        await useCardSamples(state);
        // 只复用隔离页面和本机接口，整站由 127.0.0.1 提供，不调用录制函数。
        await film(
          { browser, fixtures, state, folder, viewport },
          {
            name: "card-gallery",
            play: (session) => collect(session, folder, reference),
          },
        );
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}
await run();
