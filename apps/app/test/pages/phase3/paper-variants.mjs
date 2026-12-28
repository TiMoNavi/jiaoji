/** U08 的四种虚构公开版。各自比较手机和桌面纸面内的字号、断行和图文位置。 */
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixtureFor, openFixtures, origin } from "./backend.mjs";
import { checkLayout, ready, withReview } from "./capture.mjs";
import { eventFor } from "./events.mjs";
import { ProfileData, newBlockId, newFactId } from "@jiaoji/schema";
import { checkWidth } from "./revision-3/paper-metrics.mjs";
import { comparePaper, measurePaper } from "./paper-geometry.mjs";
import { profileKinds } from "./profiles.mjs";

function withSkills(page) {
  const block = "strengths";
  const words = ["路径设计", "线路图", "手绘", "路口调研", "振动反馈"];
  const facts = words.map((word) => ({
    id: newFactId(),
    block,
    role: "evidence",
    text: word,
    data: { word },
    status: "confirmed",
    audience: "public",
    source: { kind: "withheld" },
  }));
  const skills = { id: newBlockId(), type: block, factIds: facts.map((fact) => fact.id) };
  page.profile = ProfileData.parse({
    ...page.profile,
    facts: [...page.profile.facts, ...facts],
    layout: { ...page.profile.layout, blocks: [...page.profile.layout.blocks, skills] },
  });
}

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
  await checkLayout(page);
  const scope = page.locator(".profile-document[data-fitted] .amber-main");
  assert(sample.lines.some(({ text }) => text.includes(test.profile.owner.displayName)));
  if (test.kind === "rich") {
    assert(sample.columns.some(([cls, count]) => cls.includes("cloud-block") && count === 2));
    assert(sample.columns.some(([cls, count]) => cls.includes("shortcut-grid") && count === 3));
  }
  const sizes = await scope.evaluate(fonts);
  assert(sizes.length && sample.elements.length && sample.lines.length);
  return { sample, sizes };
}

async function compareVariants(browser, test) {
  let baseline;
  let phone;
  const results = [];
  for (const width of [1440, 768, 390, 320]) {
    const viewport = { width, height: width === 1440 ? 900 : 844 };
    const current = await withReview(browser, viewport, test, false, (page) => read(page, test));
    baseline ??= current;
    checkWidth(current.sample, width);
    if (width < 600) phone ??= current;
    const reference = width < 600 ? phone : baseline;
    assert.deepEqual(current.sample.sections, baseline.sample.sections);
    assert.deepEqual(current.sample.columns, baseline.sample.columns);
    assert.deepEqual(
      current.sample.lines.map((item) => item.text),
      baseline.sample.lines.map((item) => item.text),
    );
    const report = comparePaper(reference.sample, current.sample);
    assert.deepEqual(current.sizes, reference.sizes, "纸面内部的字体或行高有变化");
    assert(report.width <= width && report.width > 0);
    results.push(report.maxError);
  }
  console.info(
    "同版",
    test.kind,
    "文字元素",
    baseline.sizes.length,
    "两种纸面各自的最大偏差",
    Math.max(...results),
  );
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
try {
  const fixtures = await openFixtures(browser);
  try {
    for (const kind of profileKinds) {
      const test = fixtureFor(await eventFor(2, false), kind);
      if (kind === "rich") withSkills(test.guest[test.pagePath]);
      fixtures.use(test);
      await compareVariants(browser, test);
    }
  } finally {
    fixtures.close();
  }
} finally {
  await browser.close();
}
