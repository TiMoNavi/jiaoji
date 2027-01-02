// 启动两个站点后运行 node --import tsx apps/app/test/pages/phase3/paper-geometry.mjs
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { ProfileData } from "@jiaoji/schema";
import { fixtureFor, openFixtures, origin } from "./backend.mjs";
import { checkLayout, ready, withReview } from "./capture.mjs";
import { eventFor } from "./events.mjs";
import { setup, finish, origin as appOrigin } from "../backend.mjs";
import { profileFor } from "./profiles.mjs";
import { checkWidth, structure } from "./revision-3/paper-metrics.mjs";
import { openSharePaper, plainProof } from "./share-image.mjs";

const widths = [1440, 768, 390, 320];

// 在真实 DOM 逐个字量行首、行尾，坐标还原到未缩放的纸面，排除纸外按钮、目录和装饰动画。
function geometry(main, shared = false) {
  const paper = main.getBoundingClientRect();
  const ratio = main.offsetWidth / paper.width;
  const box = ({ left, top, width, height }) =>
    [left - paper.left, top - paper.top, width, height].map((n) => n * ratio);
  const elements = [];
  const lines = [];
  const photos = [];
  const range = new Range();
  const blocks = main.querySelectorAll("*");
  for (const item of blocks) {
    if (shared && item.closest('#contact, a[href="#contact"]')) continue;
    if (item.closest("svg, .visually-hidden") || !item.checkVisibility()) continue;
    const rect = item.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    elements.push([item.tagName, item.className, ...box(rect)]);
    if (item.tagName === "IMG") photos.push(box(rect));
    for (const node of item.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
      range.selectNodeContents(node);
      const rows = [...range.getClientRects()].filter((r) => r.width);
      const breaks = [];
      if (rows.length > 1) {
        let top;
        for (let n = 0; n < node.length; n++) {
          range.setStart(node, n);
          range.setEnd(node, n + 1);
          const y = range.getBoundingClientRect().top;
          if (top !== undefined && Math.abs(y - top) > 1) breaks.push(n);
          top = y;
        }
      }
      lines.push({ text: node.textContent, breaks, boxes: rows.map(box) });
    }
  }
  return { width: paper.width, height: paper.height * ratio, elements, lines, photos };
}

export async function measurePaper(scope) {
  const content = scope.locator(".profile-document[data-fitted] .amber-main");
  await content.waitFor();
  await content.evaluate(async (main) => {
    // 未滚到下方作品时，懒加载可能一直未发请求。只在测量页主动加载全部纸面图片。
    const images = [...main.querySelectorAll("img")];
    for (const image of images) if (image.loading === "lazy") image.loading = "eager";
    async function settle() {
      await Promise.all(images.map((image) => image.decode()));
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const missing = images.filter((image) => !image.complete || !image.naturalWidth).length;
        reject(new Error("等待纸面稳定超时（15 秒），未载入图片 " + missing + " 张"));
      }, 15_000);
    });
    try {
      await Promise.race([settle(), deadline]);
    } finally {
      clearTimeout(timer);
    }
  });
  return { ...(await content.evaluate(geometry)), ...(await content.evaluate(structure)) };
}

function samePositions(expected, current, label) {
  assert.equal(current.length, expected.length, label + " 数量变化");
  let max = 0;
  for (const [i, row] of expected.entries()) {
    assert.equal(current[i].length, row.length, label + " 项数变化");
    for (const [j, value] of row.entries()) {
      const actual = current[i][j];
      if (typeof value === "string") assert.equal(actual, value, label + " 顺序变化");
      else {
        const error = Math.abs(value - actual);
        assert(error < 0.1, label + " 第 " + (i + 1) + " 项偏移 " + error + "px");
        max = Math.max(max, error);
      }
    }
  }
  return max;
}

export function comparePaper(sample, current) {
  assert.deepEqual(current.sections, sample.sections, "栏目顺序改变");
  assert.deepEqual(current.columns, sample.columns, "左右位置或入口数量改变");
  assert(current.orderedCover, "封面图文次序错误");
  assert(
    current.columns.every(([, count, horizontal]) => count >= 2 && horizontal),
    "左右位置被堆叠",
  );
  assert(current.canvas === 456 || current.canvas === 868, "纸面宽度不对");
  assert.equal(current.body, current.canvas === 456 ? 416 : 820, "版心宽度不对");
  const breaks = (report) => report.lines.map((line) => [line.text, line.breaks]);
  const positions = (report) => report.lines.flatMap((line) => line.boxes);
  assert.deepEqual(breaks(current), breaks(sample), "正文或断行位置改变");
  assert(Math.abs(current.height - sample.height) < 0.1, "整页高度未等比缩放");
  const maxError = Math.max(
    samePositions(sample.elements, current.elements, "版面"),
    samePositions(sample.photos, current.photos, "图片"),
    samePositions(positions(sample), positions(current), "文字"),
  );
  return {
    width: current.width,
    canvas: current.canvas,
    minimum: current.minimum,
    elements: current.elements.length,
    lines: positions(current).length,
    wraps: current.lines.reduce((n, line) => n + line.breaks.length, 0),
    photos: current.photos.map(([, , w, h]) => [Math.round(w), Math.round(h)]),
    maxError,
  };
}

async function clickAtText(page, sample) {
  const title = page.locator(".profile-document .greeting");
  const before = await title.boundingBox();
  const x = Math.floor(before.x + before.width / 2);
  const y = Math.floor(before.y + before.height / 2);
  assert.equal(await page.locator(".paper-zoom").count(), 0);
  await page.mouse.click(x, y);
  comparePaper(sample, await measurePaper(page));
  await page.mouse.dblclick(x, y);
  const current = await measurePaper(page);
  comparePaper(sample, current);
  assert.equal(current.width, sample.width, "单击或双击改变纸面宽度");
  assert.equal(await page.locator(".profile-document[data-zoomed]").count(), 0);
  const after = await title.boundingBox();
  assert(Math.abs(after.x - before.x) < 1 && Math.abs(after.y - before.y) < 1, "文本点按造成位移");
}

async function checkPinch(page, sample, y = 215) {
  const client = await page.context().newCDPSession(page);
  const input = (type, d) =>
    client.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: d
        ? [
            { x: 190 - d, y, id: 1 },
            { x: 190 + d, y, id: 2 },
          ]
        : [],
    });
  try {
    await input("touchStart", 40);
    for (const d of [48, 60, 75, 80]) await input("touchMove", d);
    await input("touchEnd");
    await page.waitForFunction(() => visualViewport.scale > 1.05);
    const current = await measurePaper(page);
    comparePaper(sample, current);
    assert.equal(current.width, sample.width, "双指只应触发原生缩放");
  } finally {
    await client.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    await client.detach();
  }
}

export async function exercisePaper(page, sample) {
  await clickAtText(page, sample);
  if (page.viewportSize().width === 390) await checkPinch(page, sample);
  if (page.viewportSize().width === 1440) {
    const rail = page.locator(".profile-document .rail");
    const link = rail.locator('a[href="#about"]');
    await link.focus();
    await page.keyboard.press("Enter");
    const about = await page.locator(".profile-document #about:focus").boundingBox();
    const side = await rail.boundingBox();
    assert(about.x >= side.x + side.width - 1, "目录遮挡了章节开头");
  }
  await page.locator('.profile-document .shortcut[href="#about"]').click();
  await page.locator(".profile-document #about:focus").waitFor();
  assert.equal(await page.locator(".profile-document[data-zoomed]").count(), 0);
  await checkLayout(page);
}

async function inactivePanel(browser, width) {
  const shell = await setup(browser, { width, height: 844 });
  const { page } = shell;
  try {
    const profile = profileFor("plain", "owner");
    profile.meta = { view: "owner", draftVersion: 1, updatedAt: profile.meta.updatedAt };
    Object.assign(shell.data["/me/profile/draft"], { profile, draft_version: 1 });
    await page.goto(appOrigin + "/chat");
    await page.locator(".ui-as-panel[inert] .profile-document").waitFor({ state: "attached" });
    await page.getByRole("button", { name: "Open 我的画像", exact: true }).click();
    const active = page.locator(".ui-as-panel:not([inert])");
    const sample = await measurePaper(active);
    await active.locator(".greeting").click();
    const current = await measurePaper(active);
    comparePaper(sample, current);
    assert.equal(current.width, sample.width);
    assert.equal(await active.locator(".paper-zoom").count(), 0);
  } finally {
    await finish(shell);
  }
}

async function checkMesh(page) {
  const layer = page.locator(".profile-document .cover-mesh:visible");
  for (const reducedMotion of ["no-preference", "reduce"]) {
    await page.emulateMedia({ reducedMotion });

    const expected = reducedMotion === "reduce" ? "mesh-still" : "mesh-live";
    await page.locator(".profile-document ." + expected).waitFor();
    assert.equal(await layer.count(), 1, "封面网格应只出现一层");
    assert.equal(
      await layer
        .locator(".speck")
        .first()
        .evaluate((dot) => getComputedStyle(dot).fill),
      "rgb(135, 83, 231)",
    );
  }
}

export async function checkProofZoom(page, panel) {
  const frame = panel.locator(".image-sheet-scroll");
  await frame.waitFor({ timeout: 45000 });
  const image = frame.getByRole("img", { name: "分享版长图成品" });
  await image.evaluate((node) => node.decode());
  const before = await image.boundingBox();
  const area = await frame.boundingBox();
  const x = Math.floor(area.x + area.width / 2);
  const y = Math.floor(area.y + area.height / 2);
  await page.mouse.dblclick(x, y);
  const current = await image.boundingBox();
  assert.equal(current.width, before.width, "长图不处理双击缩放");
  assert(current.width <= area.width + 1);
  assert.equal(await image.evaluate((item) => item.naturalWidth), 1080);
  await panel.getByRole("button", { name: "确认保存长图" }).click({ trial: true });
}

async function inspectProof(page, sample) {
  const home = page.locator(".paper-home");
  const save = home.getByRole("button", { name: "保存长图", exact: true });
  await page.goto(origin + "/me");
  await save.waitFor();
  comparePaper(sample, await measurePaper(home));
  const panel = await plainProof(page, save);
  await checkProofZoom(page, panel);
  await panel.getByRole("button", { name: "关闭分享版" }).click();
  await panel.waitFor({ state: "hidden" });
}

export async function checkShortCover(page) {
  const paper = page.locator(".profile-document");
  const sample = await measurePaper(page);
  assert.equal(await paper.locator("[data-brief],.paper-zoom,.opening-portrait").count(), 0);
  assert.equal(await paper.locator("#about .portrait").count(), 1);
  assert.equal(await paper.locator("#about .bio-facts dd").count(), 1);
  assert.equal(await paper.locator("#life").count(), 1);
  await paper.locator("#about .portrait").click();
  const after = await measurePaper(page);
  comparePaper(sample, after);
  assert.equal(after.width, sample.width);
  await checkLayout(page);
}

async function shortCover(browser, test) {
  const response = test.guest[test.pagePath];
  const original = response.profile;
  const profile = structuredClone(original);
  const title = "沿着河岸画写生地图";
  profile.facts = [
    { ...profile.facts[0], block: "interests", role: "interest", text: title, data: { title } },
  ];
  profile.layout.blocks = [
    { ...profile.layout.blocks[0], type: "interests", factIds: [profile.facts[0].id] },
  ];
  response.profile = ProfileData.parse(profile);
  try {
    await withReview(browser, { width: 390, height: 844 }, test, false, async (page) => {
      await page.goto(origin + "/p/" + profile.owner.handle);
      await page.getByRole("button", { name: "复制链接" }).waitFor();
      await ready(page);
      await checkShortCover(page);
    });
  } finally {
    response.profile = original;
  }
}

// 普通主页多一个联系栏及相应入口，纸面内其余元素仍用原来的坐标和断行标准。
async function sharedBody(page) {
  const paper = page.locator(".profile-document[data-fitted] .amber-main");
  const sections = await paper
    .locator("section:not(#contact)")
    .evaluateAll((rows) => rows.map((item) => item.id));
  const { width, elements, photos, lines } = await paper.evaluate(geometry, true);
  return {
    width,
    sections,
    elements,
    photos,
    text: lines.map(({ text, breaks }) => [text, breaks]),
    positions: lines.flatMap(({ boxes }) => boxes),
  };
}

async function compareSharedProof(browser, test, visitor) {
  const mobile = { width: 390, height: 844 };
  const share = await withReview(browser, mobile, test, false, async (page) => {
    await openSharePaper(page, origin + "/p/" + test.profile.owner.handle);
    const sample = await measurePaper(page);
    const current = await sharedBody(page);
    assert.equal(current.width, visitor.width);
    assert.deepEqual(current.sections, visitor.sections, "普通访客与分享版栏目顺序不同");
    assert.deepEqual(current.text, visitor.text, "普通访客与分享版正文或断行不同");
    samePositions(visitor.elements, current.elements, "普通访客与分享版元素");
    samePositions(visitor.photos, current.photos, "普通访客与分享版图片");
    samePositions(visitor.positions, current.positions, "普通访客与分享版文字");
    return sample;
  });
  await withReview(browser, mobile, test, true, (page) => inspectProof(page, share));
}

export async function paperGeometry(browser, test) {
  const results = [];
  let desktop;
  let phone;
  let visitor;
  for (const width of widths) {
    const viewport = { width, height: width === 1440 ? 900 : 844 };
    await withReview(browser, viewport, test, false, async (page) => {
      await page.goto(origin + "/p/" + test.profile.owner.handle);
      await page.getByRole("button", { name: "复制链接" }).waitFor();
      await ready(page);
      const sample = await measurePaper(page);
      if (width === 390) visitor = await sharedBody(page);
      desktop ??= sample;
      checkWidth(sample, width);
      if (width < 600) phone ??= sample;
      const baseline = width < 600 ? phone : desktop;
      assert.deepEqual(sample.sections, desktop.sections, "四个宽度栏目顺序要一致");
      assert.deepEqual(sample.columns, desktop.columns, "四个宽度左右结构要一致");
      assert.deepEqual(
        sample.lines.map((line) => line.text),
        desktop.lines.map((line) => line.text),
        "切换纸面会丢失内容",
      );
      const report = comparePaper(baseline, sample);
      assert(report.photos.length >= 2 && report.wraps > 0, "需要同时包含两张图片和多行文字的样例");
      assert(report.width <= width && report.width > 0);
      if (width < 1440) assert(report.width < desktop.width, "窄屏未缩小");
      await exercisePaper(page, sample);
      if (width === 390) await checkMesh(page);
      results.push({ viewport: width, ...report });
    });
  }
  await compareSharedProof(browser, test, visitor);
  await shortCover(browser, test);
  for (const width of [390, 1280]) await inactivePanel(browser, width);
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    const backend = await openFixtures(browser);
    try {
      const test = fixtureFor(await eventFor(2, false), "rich");
      backend.use(test);
      console.info(await paperGeometry(browser, test));
    } finally {
      backend.close();
    }
  } finally {
    await browser.close();
  }
}
