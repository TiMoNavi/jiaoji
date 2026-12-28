// node --import tsx apps/app/test/pages/phase3/revision-3/publish-stories.mjs <仓库外目录> [390|1440|both]
// 复用已运行的本机产品页。账号、三次发布、起草失败和重试都由页面路由提供。
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { origin } from "../backend.mjs";
import { outputFolder, ready, reviewPage, shot, viewports } from "../capture.mjs";
import { button } from "../checklist-actions.mjs";
import { reportFailure, routeSample, sample, stories, unavailable } from "./publish-fixture.mjs";
import { panelShot, positionPanel } from "./publish-frame.mjs";

const [directory, width = "both"] = process.argv.slice(2);
const sizes = viewports.filter((size) => width === "both" || String(size.width) === width);
assert(sizes.length, "请选择 390、1440 或 both");
const folder = await outputFolder(directory);
const firstClause = "我整理了访谈中的地方戏曲片段";

// 不用标题属性或隐藏节点代替真正可读的正文。检查每一行在屏幕内，且没有被浮层遮住。
function readable(node) {
  const range = new Range();
  range.selectNodeContents(node);
  const lines = [...range.getClientRects()].filter((line) => line.width && line.height);
  const target = node.closest("button") ?? node;
  return (
    lines.length > 0 &&
    lines.every((line) => {
      if (
        line.left < -1 ||
        line.right > innerWidth + 1 ||
        line.top < 0 ||
        line.bottom > innerHeight
      )
        return false;
      return target.contains(
        document.elementFromPoint(line.left + line.width / 2, line.top + line.height / 2),
      );
    })
  );
}

async function safePage(page) {
  const text = await page.locator("body").innerText();
  assert.doesNotMatch(text, /127\.0\.0\.1|localhost|[a-z]:\\|https?:\/\/|@|\d{7}|微信号|二维码/i);
  const contacts = [
    "canvas",
    '[href^="mailto:"]',
    '[href^="tel:"]',
    '[aria-label*="二维码"]',
    '[alt*="二维码"]',
    '[src*="/contact"]',
    '[src*="/qr"]',
    "[data-contact]",
    ".qr-list",
    ".qr-code",
    ".contact-channels",
  ];
  assert.equal(await page.locator(":is(" + contacts.join(",") + "):visible").count(), 0);
}

function snapshots(page, state, images) {
  return async (name, focus) => {
    if (state.failure) throw state.failure;
    await focus.waitFor();
    await ready(page);
    const panel = await focus.evaluate(positionPanel);
    if (!panel)
      await focus.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.mouse.move(1, 1);
    await ready(page);
    assert(await focus.evaluate(readable), name + " 的文字被遮住或没有显示");
    await safePage(page);
    if (panel) {
      const frame = await panelShot(page, folder, "publish-" + name, focus);
      images.push(frame.file);
      return frame.needsTail;
    }
    images.push(await shot(page, folder, "publish-" + name));
  };
}

async function open({ page, panel, review }) {
  const facts = page.locator(".iv-review .iv-facts");
  for (const row of stories) await facts.getByText(row.text, { exact: true }).waitFor();
  await button(page, "都对，看看效果").click();
  await button(review, "让 AI 提炼短句").waitFor();
  assert.match(await review.innerText(), /共 3 条经历/);
  assert.equal(await review.getByRole("checkbox").count(), 0, "再次发布不沿用上次选择");
  const permission = panel.getByRole("checkbox", { name: /本次发布允许未登录访客/ });
  assert(!(await permission.isChecked()));
}

async function card({ panel, take }, name, expected) {
  await button(panel, "卡片").click();
  const preview = panel.getByRole("article", { name: "卡片预览" });
  const line = preview.locator(".timeline-copy .role");
  await line.waitFor();
  assert.equal(await line.innerText(), expected);
  assert(
    !(await preview.innerText()).includes(
      expected === firstClause ? stories[0].summary : firstClause,
    ),
  );
  await take(name, line);
}

async function manual({ panel, take }, name) {
  await button(panel, "完整画像").click();
  const paper = panel.locator(".pv-manual .profile-paper");
  const descriptions = paper.locator(".product-description");
  await descriptions.first().waitFor();
  assert.deepEqual(
    await descriptions.allInnerTexts(),
    stories.map((row) => row.text),
  );
  for (const [index, row] of stories.entries()) {
    const item = paper.locator(".product-item").filter({ hasText: row.title });
    const original = item.getByText(row.text, { exact: true });
    if (index === 0 || !(await original.evaluate(readable)))
      await take(name + "-" + (index + 1), original);
  }
}

async function failDraft({ state, review, take }, name) {
  state.expected = "unavailable";
  await button(review, "让 AI 提炼短句").click();
  const error = review.getByRole("alert");
  await error.waitFor();
  assert((await error.innerText()).includes(unavailable));
  assert.equal(await review.getByRole("checkbox").count(), 0);
  await button(review, "重新起草").waitFor();
  await take(name, error);
}

async function retry({ state, review, take }) {
  state.expected = "draft";
  await button(review, "重新起草").click();
  await review.getByText("已勾选 0 条。", { exact: true }).waitFor();
  const rows = review.getByRole("listitem");
  assert.equal(await rows.count(), stories.length);
  for (const [index, story] of stories.entries()) {
    const row = rows.nth(index);
    assert.equal(await row.locator("strong").innerText(), story.summary);
    assert.equal(await row.locator(".pp-original").innerText(), story.text);
    assert(!(await row.getByRole("checkbox").isChecked()));
  }
  await take("retry-unchecked", rows.first().locator(".pp-original"));
}

async function choose({ review, take }) {
  const checks = review.getByRole("checkbox");
  await checks.nth(0).check();
  await checks.nth(1).check();
  await checks.nth(2).check();
  await checks.nth(1).uncheck();
  await review.getByText("已勾选 2 条。", { exact: true }).waitFor();
  assert.deepEqual(await checks.evaluateAll((nodes) => nodes.map((node) => node.checked)), [
    true,
    false,
    true,
  ]);
  const originals = review.locator(".pp-original");
  const needsTail = await take("selected-first", originals.first());
  if (needsTail || !(await originals.last().evaluate(readable)))
    await take("selected-last", originals.last());
}

async function publish({ panel, state, dialog, take }, selected, name, again = true) {
  const previous = state.publications.length;
  state.expected = selected;
  await button(panel, "确认并发布").click();
  await dialog.getByText(/当前没有可分享的公开版/).waitFor();
  assert.equal(state.publications.length, previous + 1);
  assert.equal(await button(dialog, "复制链接").count(), 0);
  await take(name, dialog.getByRole("heading", { name: "发布好了" }));
  if (again) {
    await button(dialog, "返回修改").click();
    await dialog.waitFor({ state: "hidden" });
  }
}

async function verify(scope) {
  await open(scope);
  await card(scope, "card-before", firstClause);
  await failDraft(scope, "failed-retry");
  await retry(scope);
  await choose(scope);
  await card(scope, "card-selected", stories[0].summary);
  await manual(scope, "manual-selected");
  await publish(scope, [stories[0], stories[2]], "done-selected");

  await open(scope);
  await card(scope, "card-new-version", firstClause);
  await publish(scope, [], "done-new-version");

  await open(scope);
  await failDraft(scope, "failed-original");
  await manual(scope, "manual-original");
  await publish(scope, [], "done-original", false);
  assert.equal(scope.state.attempts, 3);
  assert.equal(scope.state.publications.length, 3);
}

async function run(browser, viewport) {
  const state = await sample();
  const { page, errors } = await reviewPage(browser, viewport, { signed: true, when: state.when });
  const panel = page.getByRole("region", { name: "预览与发布" });
  const review = panel.getByRole("region", { name: "发布前核对卡片短句" });
  const dialog = page.getByRole("dialog", { name: "发布好了" });
  const images = [];
  try {
    await routeSample(page, state, errors);
    await page.goto(origin + "/chat?event=" + state.eventId + "&step=review");
    await verify({ page, panel, review, dialog, state, take: snapshots(page, state, images) });
    if (state.failure) throw state.failure;
    assert.deepEqual(errors, []);
    const selections = state.publications.map((item) => item.confirmed_summaries ?? []);
    const evidence = {
      viewport,
      source: "本机虚构样例，回放已复核的三条经历短句",
      selections,
      images,
    };
    await writeFile(
      join(folder, "publish-" + viewport.width + ".json"),
      JSON.stringify(evidence, null, 2),
    );
    console.info(viewport.width, "经历短句、重发与失败后原文发布通过", images.length);
  } catch (error) {
    reportFailure(state.failure ?? error, [viewport.width, images.at(-1) ?? "进入预览前"]);
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  headless: true,
  args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"],
});
try {
  for (const viewport of sizes) await run(browser, viewport);
} catch (error) {
  reportFailure(error, "打开发布样例");
} finally {
  await browser.close();
}
