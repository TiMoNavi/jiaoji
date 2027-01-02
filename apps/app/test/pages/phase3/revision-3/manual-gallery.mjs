/** 截取公开说明书的真实排版，保留手机和电脑各自的纸面宽度。 */
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { fixtureFor, openFixtures, origin } from "../backend.mjs";
import { checkLayout, outputFolder, ready, shot, withReview } from "../capture.mjs";
import { eventFor } from "../events.mjs";
import { comparePaper, measurePaper } from "../paper-geometry.mjs";
import { withSkills } from "./manual-case.mjs";
import { checkWidth } from "./paper-metrics.mjs";

async function paperOnly(page, file) {
  const paper = page.locator(".profile-document[data-fitted] .amber-main");
  const bounds = await paper.boundingBox();
  assert(bounds?.width > 0 && bounds.height > 0 && bounds.height < 10000);
  // 把可视区向下拉长再取纸面，避免固定的站点按钮挡住末行。宽度和内容均不变。
  const { width } = page.viewportSize();
  await page.setViewportSize({ width, height: Math.ceil(bounds.height) + 400 });
  await ready(page);
  const clip = await paper.boundingBox();
  assert(clip && Math.abs(bounds.height - clip.height) < 1);
  assert(clip.y >= 0 && clip.height + clip.y <= page.viewportSize().height);
  const png = await page.screenshot({ clip, animations: "disabled", caret: "initial" });
  assert(Math.abs(png.readUInt32BE(16) - bounds.width) <= 1);
  assert(Math.abs(png.readUInt32BE(20) - bounds.height) <= 1);
  await writeFile(file, png);
}

async function collect(page, profile, folder, kind) {
  const { width } = page.viewportSize();
  await page.goto(origin + "/p/" + profile.owner.handle);
  await page.getByRole("button", { name: "复制链接" }).waitFor();
  await ready(page);
  const before = await measurePaper(page);
  checkWidth(before, width);
  const paper = page.locator(".profile-document[data-fitted] .amber-main");
  assert((await paper.innerText()).includes(profile.owner.displayName));
  assert(
    !/二维码|微信号|[0-9]{7}|@|https?:|localhost|电话|我负责的部分/u.test(await paper.innerText()),
  );
  assert.equal(await paper.locator("img[src*='avatar-'], .qr-list, [data-contact]").count(), 0);
  if (kind === "rich") {
    assert(before.columns.some(([cls, count]) => cls.includes("cloud-block") && count === 2));
    assert(before.columns.some(([cls, count]) => cls.includes("shortcut-grid") && count === 3));
  }
  await checkLayout(page);
  await shot(page, folder, "public-" + kind);
  await paperOnly(page, join(folder, "manual-" + kind + "-" + width + ".png"));
  const after = await measurePaper(page);
  const sample = comparePaper(before, after);
  console.info(kind, width, sample.width, sample.minimum, sample.lines);
  return before;
}

async function compare(browser, fixtures, folder, kind) {
  const test = fixtureFor(await eventFor(2, false), kind);
  if (kind === "rich") withSkills(test.guest[test.pagePath]);
  fixtures.use(test);
  const reference = new Map();
  for (const width of [1440, 768, 390, 320]) {
    const viewport = { width, height: width === 1440 ? 900 : 844 };
    const sample = await withReview(browser, viewport, test, false, (page) =>
      collect(page, test.profile, folder, kind),
    );
    if (reference.has(sample.canvas)) comparePaper(reference.get(sample.canvas), sample);
    reference.set(sample.canvas, sample);
  }
  assert.deepEqual(reference.get(456).columns, reference.get(868).columns);
  assert.deepEqual(reference.get(456).sections, reference.get(868).sections);
}

const folder = await outputFolder(process.argv[2]);
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"],
});
try {
  const fixtures = await openFixtures(browser);
  try {
    for (const kind of ["rich", "simple"]) await compare(browser, fixtures, folder, kind);
  } finally {
    fixtures.close();
  }
} finally {
  await browser.close();
}
