// node --import tsx apps/app/test/pages/phase3/first.mjs <仓库外目录> [390|1440|both] [home|manual|both]
import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { fixtureFor, openFixtures, origin } from "./backend.mjs";
import { outputFolder, sequence, shot, viewports, withReview } from "./capture.mjs";
import { eventFor } from "./events.mjs";
import { manualReview } from "./manual.mjs";
import { profileKinds } from "./profiles.mjs";

const [directory, width = "both", suite = "both"] = process.argv.slice(2);
assert(["390", "1440", "both"].includes(width));
assert(["home", "manual", "both"].includes(suite));
const folder = await outputFolder(directory);

async function icebreaker(page, home, images) {
  assert.equal(home.main.button.target, "icebreaker");
  assert.equal(home.main.steps[0].progress, "done");
  await page.locator(".mh-action").filter({ hasText: home.main.button.label }).click();
  const panel = page.getByRole("dialog", { name: "破冰问答" });
  await panel.waitFor();
  images.push(await shot(page, folder, "home-icebreak-dialog"));
  for (const name of ["换朋友回答", "看看追问", "再来一题"]) {
    await panel.getByRole("button", { name, exact: true }).click();
  }
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
}

async function checkEntrances(main, width) {
  const layout = await main.locator(".mh-tools").evaluate(async (nav) => {
    await document.fonts.ready;
    const box = nav.getBoundingClientRect();
    const rows = new Map();
    const crowded = [];
    for (const button of nav.querySelectorAll(".mh-slot")) {
      const { top, x, width } = button.getBoundingClientRect();
      if (!rows.has(top)) rows.set(top, []);
      rows.get(top).push(x + width / 2);
      if (button.dataset.status !== "upcoming") continue;
      const label = button.querySelector("span");
      const height = Number.parseFloat(getComputedStyle(label).lineHeight);
      if (label.offsetHeight > height + 1 || label.scrollWidth > label.clientWidth + 1)
        crowded.push(button.dataset.kind);
    }
    return { rows: Array.from(rows.values()), center: box.x + box.width / 2, crowded };
  });
  assert.deepEqual(layout.crowded, [], "待开放时间折行或溢出");
  if (layout.rows.flat().length === 5) {
    assert.deepEqual(
      layout.rows.map((row) => row.length),
      width <= 500 ? [3, 2] : [5],
    );
    for (const row of layout.rows) {
      const middle = (row[0] + row.at(-1)) / 2;
      assert(Math.abs(middle - layout.center) < 1, "五个入口每行应居中");
    }
  }
}

async function homeReview(browser, viewport, test) {
  return withReview(browser, viewport, test, true, async (page) => {
    const { home, route, phase, member } = test.event;
    await page.goto(origin + route);
    const main = page.locator('.mh[data-event-id="' + home.event_id + '"]');
    await main.locator(".mh-guide").waitFor();
    const quest = await main.locator("#member-quest").innerText();
    assert(quest.includes(home.main.headline), "本段主线没有显示");
    const label = await main.locator(".mh-action").first().innerText();
    assert(label.includes(home.main.button.label), "本段主按钮不符");
    const visible = await main
      .locator(".mh-slot[data-kind]:visible")
      .evaluateAll((items) => items.map((item) => item.dataset.kind));
    const enabled = home.slots.filter((slot) => slot.status !== "closed").map((slot) => slot.kind);
    assert.deepEqual(visible, enabled, "未开启入口或顺序有误");
    await checkEntrances(main, viewport.width);
    assert(
      test.requests.some((call) => call.path === "/api/invites/" + member.code && call.signed),
    );
    assert(test.requests.some((call) => call.path.endsWith("/home") && call.signed));
    const images = await sequence(page, folder, "home-" + phase, ".mh-guide");
    if (phase === "icebreak") await icebreaker(page, home, images);
    return { path: route, phase, images, label, visible, state: home.profile.state };
  });
}

async function collect(browser, fixtures, viewport) {
  const homes = [];
  const manuals = [];
  if (suite !== "manual") {
    for (const stage of [0, 1, 2, 3, 4, "icebreak"]) {
      const event = stage === "icebreak" ? await eventFor(1, true) : await eventFor(stage);
      const test = fixtureFor(event);
      fixtures.use(test);
      homes.push(await homeReview(browser, viewport, test));
      console.info("活动主页", viewport.width, event.phase, homes.at(-1).images.length);
    }
  }
  if (suite !== "home") {
    const event = await eventFor(2);
    for (const kind of profileKinds) {
      const test = fixtureFor(event, kind);
      fixtures.use(test);
      const manual = await manualReview(browser, viewport, test, folder);
      manuals.push({ kind, ...manual });
      console.info("本人和访客", viewport.width, kind, manual.self.file ?? "无导出");
    }
  }
  const name = "first-" + suite + "-" + viewport.width + ".json";
  const report = {
    source: "本机产品页，回环接口，虚构活动与手填人物，无模型画面",
    viewport,
    homes,
    manuals,
  };
  await writeFile(join(folder, name), JSON.stringify(report, null, 2) + "\n");
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
try {
  const fixtures = await openFixtures(browser);
  try {
    for (const viewport of viewports)
      if (width === "both" || width === String(viewport.width))
        await collect(browser, fixtures, viewport);
  } finally {
    fixtures.close();
  }
} finally {
  await browser.close();
}
