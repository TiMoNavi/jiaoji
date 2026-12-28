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
import { plainProof } from "./share-image.mjs";

const widths = [1440, 768, 390, 320];

// 在真实 DOM 逐个字量行首、行尾，坐标还原到未缩放的纸面，排除纸外按钮、目录和装饰动画。
function geometry(main) {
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
  return content.evaluate(geometry);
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
    elements: current.elements.length,
    lines: positions(current).length,
    wraps: current.lines.reduce((n, line) => n + line.breaks.length, 0),
    photos: current.photos.map(([, , w, h]) => [Math.round(w), Math.round(h)]),
    maxError,
  };
}

async function clickAtText(page, measurement) {
  const title = page.locator(".profile-document .greeting");
  const box = await title.boundingBox();
  const x = Math.floor(box.x + box.width / 2);
  const y = Math.floor(box.y + box.height / 2);
  const press = () =>
    page.viewportSize().width === 390 ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
  await press();
  const large = page.locator(".profile-document[data-zoomed]");
  await large.waitFor();
  const expanded = await measurePaper(page);
  assert(expanded.width > measurement.width, "点按没有放大");
  comparePaper(measurement, expanded);
  if (page.viewportSize().width < 768) {
    const after = await title.boundingBox();
    assert(Math.abs(after.x + after.width / 2 - x) < 3, "横向偏离点按位置");
    assert(Math.abs(after.y + after.height / 2 - y) < 3, "纵向偏离点按位置");
    assert(
      await large.evaluate((node) => node.scrollLeft > 0 && node.scrollWidth > node.clientWidth),
    );
  }
  await press();
  await large.waitFor({ state: "detached" });
  assert(Math.abs((await title.boundingBox()).width - box.width) < 1);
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
    const large = await measurePaper(page);
    assert(Math.abs(large.width / sample.width - 2) < 0.02, "双指缩放倍率不对");
    assert.equal(await page.evaluate(() => visualViewport.scale), 1, "发生浏览器二次缩放");
    comparePaper(sample, large);
    await page.touchscreen.tap(190, y);
    await page.locator(".profile-document[data-zoomed]").waitFor({ state: "detached" });
  } finally {
    await client.detach();
  }
}

async function checkDesktopAnchor(page) {
  const paper = page.locator(".profile-document");
  const main = paper.locator(".amber-main");
  const links = paper.locator(".shortcut");
  const [before, first, second] = await Promise.all(
    [main, links.nth(0), links.nth(1)].map((node) => node.boundingBox()),
  );
  const gap = Math.floor((first.x + first.width + second.x) / 2);
  const points = [
    [Math.floor(before.x + before.width * 0.18), Math.floor(before.y + 245)],
    [gap, Math.floor(first.y + first.height / 2)],
  ];
  for (const [x, y] of points) {
    await page.mouse.click(x, y);
    const large = await main.boundingBox();
    assert(large.width > before.width, "桌面点按正文未放大");
    samePoint(before, large, x, y);
    await page.mouse.click(x, y);
    const restored = await main.boundingBox();
    assert(Math.abs(restored.width - before.width) < 1, "点按原处未还原，可能误入了快捷入口");
    samePoint(before, restored, x, y);
  }
}

export async function exercisePaper(page, sample) {
  if (page.viewportSize().width === 1440) await checkDesktopAnchor(page);
  await clickAtText(page, sample);
  if (page.viewportSize().width === 390) await checkPinch(page, sample);
  const zoom = page.locator(".paper-zoom");
  await zoom.focus();
  await page.keyboard.press("Enter");
  await page.locator(".profile-document[data-zoomed]").waitFor();
  if (page.viewportSize().width === 1440) {
    const rail = page.locator(".profile-document .rail");
    await rail.locator('a[href="#about"]').click();
    const about = await page.locator(".profile-document #about:focus").boundingBox();
    const side = await rail.boundingBox();
    assert(about.x >= side.x + side.width - 1, "目录遮挡了章节开头");
    await zoom.focus();
  }
  await page.keyboard.press("Space");
  await page.locator(".profile-document[data-zoomed]").waitFor({ state: "detached" });
  await page.locator('.profile-document .shortcut[href="#about"]').click();
  await page.locator(".profile-document #about:focus").waitFor();
  assert.equal(await page.locator(".profile-document[data-zoomed]").count(), 0, "点击链接误放大");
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
    await active.getByRole("button", { name: "放大说明书" }).click();
    await active.locator(".profile-document[data-zoomed]").waitFor();
    await active.getByRole("button", { name: "还原说明书" }).click();
    await active.locator(".greeting").click();
    await active.locator(".profile-document[data-zoomed]").waitFor();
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

function samePoint(before, current, x, y) {
  const left = current.x + ((x - before.x) * current.width) / before.width;
  const top = current.y + ((y - before.y) * current.height) / before.height;
  assert(Math.abs(left - x) < 2, "缩放后横向偏离点按位置");
  assert(Math.abs(top - y) < 2, "缩放后纵向偏离点按位置");
}

export async function checkProofZoom(page, panel) {
  const frame = panel.locator(".image-sheet-scroll[data-fitted]");
  await frame.waitFor({ timeout: 45000 });
  const image = frame.getByRole("img", { name: "分享版长图成品" });
  const before = await image.boundingBox();
  const area = await frame.boundingBox();
  const x = Math.floor(area.x + area.width / 2);
  const y = Math.floor(area.y + area.height / 2);
  const tap = () =>
    page.viewportSize().width === 390 ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
  await tap();
  const large = await image.boundingBox();
  assert(large.width > before.width && Math.abs(large.width - 1080) < 1, "成品未同步放大");
  samePoint(before, large, x, y);
  assert.equal(await image.evaluate((item) => item.naturalWidth), 1080);
  await panel.getByRole("button", { name: "确认保存长图" }).click({ trial: true });
  await tap();
  const restored = await image.boundingBox();
  assert(
    Math.abs(restored.width - before.width) < 1 && Math.abs(restored.height - before.height) < 1,
    "成品未还原",
  );
  samePoint(before, restored, x, y);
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
  const cover = paper.locator('.amber[data-brief="signature"] .signature');
  const jump = paper.getByRole("link", { name: "跳到正文", exact: true });
  await jump.waitFor();
  const sample = await measurePaper(page);
  const large = page.locator(".profile-document[data-zoomed]");
  for (const part of [cover.locator(".portrait"), cover.locator("strong"), cover]) {
    const box = await part.boundingBox();
    const x = Math.floor(box.x + box.width * (part === cover ? 0.85 : 0.5));
    const y = Math.floor(box.y + box.height * (part === cover ? 0.8 : 0.5));
    const tap = () =>
      page.viewportSize().width === 390 ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
    await tap();
    await large.waitFor();
    assert((await cover.boundingBox()).width > sample.width);
    assert.equal(await paper.locator("#main-content:focus").count(), 0, "点按封面误跳转");
    await tap();
    await large.waitFor({ state: "detached" });
    assert(Math.abs((await cover.boundingBox()).width - sample.width) < 1);
  }
  if (page.viewportSize().width === 390) {
    const box = await cover.boundingBox();
    await checkPinch(page, sample, Math.round(box.y + box.height / 2));
  }
  await jump.click();
  await paper.locator("#main-content:focus").waitFor();
  assert.equal(await large.count(), 0, "正文快捷入口误放大");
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

export async function paperGeometry(browser, test) {
  const results = [];
  let desktop;
  for (const width of widths) {
    const viewport = { width, height: width === 1440 ? 900 : 844 };
    await withReview(browser, viewport, test, false, async (page) => {
      await page.goto(origin + "/p/" + test.profile.owner.handle);
      await page.getByRole("button", { name: "复制链接" }).waitFor();
      await ready(page);
      const sample = await measurePaper(page);
      desktop ??= sample;
      const report = comparePaper(desktop, sample);
      assert(report.photos.length >= 2 && report.wraps > 0, "需要同时包含两张图片和多行文字的样例");
      assert(report.width <= width && report.width > 0);
      if (width < 1440) assert(report.width < desktop.width, "窄屏未缩小");
      await exercisePaper(page, sample);
      if (width === 390) await checkMesh(page);
      results.push({ viewport: width, ...report });
    });
  }
  await withReview(browser, { width: 390, height: 844 }, test, true, (page) =>
    inspectProof(page, desktop),
  );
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
