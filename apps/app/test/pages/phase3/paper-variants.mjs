/** U08 的四种虚构公开版。把每种内容和自己的 1440 宽结果对比。 */
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixtureFor, openFixtures, origin } from "./backend.mjs";
import { ready, withReview } from "./capture.mjs";
import { eventFor } from "./events.mjs";
import { comparePaper, measurePaper } from "./paper-geometry.mjs";
import { profileKinds } from "./profiles.mjs";

function fonts(main) {
  const text = [...main.querySelectorAll("*")].filter(
    (el) =>
      !el.closest("svg, .visually-hidden") &&
      el.checkVisibility() &&
      [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim()),
  );
  return text.map((el) => {
    const { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing } = getComputedStyle(el);
    return [fontFamily, fontSize, fontWeight, lineHeight, letterSpacing];
  });
}

async function read(page, test) {
  await page.goto(origin + "/p/" + test.profile.owner.handle);
  await page.getByRole("button", { name: "复制链接" }).waitFor();
  await ready(page);
  const sample = await measurePaper(page);
  const scope = page.locator(".profile-document[data-fitted] .amber-main");
  assert(sample.lines.some(({ text }) => text.includes(test.profile.owner.displayName)));
  const sizes = await scope.evaluate(fonts);
  assert(sizes.length && sample.elements.length && sample.lines.length);
  return { sample, sizes };
}

async function compareVariants(browser, test) {
  let baseline;
  const results = [];
  for (const width of [1440, 768, 390, 320]) {
    const viewport = { width, height: width === 1440 ? 900 : 844 };
    const current = await withReview(browser, viewport, test, false, (page) => read(page, test));
    baseline ??= current;
    const report = comparePaper(baseline.sample, current.sample);
    assert.deepEqual(current.sizes, baseline.sizes, "纸面内部的字体或行高有变化");
    assert(report.width <= width && report.width > 0);
    results.push(report.maxError);
  }
  console.info(
    "同版",
    test.kind,
    "文字元素",
    baseline.sizes.length,
    "四宽最大偏差",
    Math.max(...results),
  );
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
try {
  const fixtures = await openFixtures(browser);
  try {
    for (const kind of profileKinds) {
      const test = fixtureFor(await eventFor(2, false), kind);
      fixtures.use(test);
      await compareVariants(browser, test);
    }
  } finally {
    fixtures.close();
  }
} finally {
  await browser.close();
}
