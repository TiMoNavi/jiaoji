import assert from "node:assert/strict";
import {
  checkBrandedHeight,
  emptyVisitorContact,
  openSharePaper,
  savePlainImage,
} from "./share-image.mjs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { origin } from "./backend.mjs";
import { ready, sequence, shot, withReview } from "./capture.mjs";

function textSamples(profile) {
  return [
    profile.facts[0].data.headline,
    profile.facts.find((item) => item.block === "projects").data.title,
    profile.facts.at(-1).data.description,
  ];
}

function paperMetrics(element, samples) {
  const rect = element.getBoundingClientRect();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  const ranges = samples.map((text) => {
    const node = nodes.find(
      (item) => item.nodeValue.includes(text) && item.parentElement.checkVisibility(),
    );
    if (!node) throw Error("找不到原文对应的可见段落");
    const range = new Range();
    range.selectNodeContents(node);
    return [...range.getClientRects()]
      .filter((line) => line.width > 8 && line.height > 4)
      .map((line) => [line.x - rect.x, line.y - rect.y, line.width, line.height]);
  });
  return { width: rect.width, height: rect.height, ranges };
}

async function documentReady(page, test) {
  const paper = page.locator(".profile-paper").first();
  await paper.locator(".profile-document").waitFor();
  await ready(page);
  const samples = textSamples(test.profile);
  const text = await paper.innerText();
  for (const sample of samples) assert(text.includes(sample), "说明书缺失栏目或正文");
  assert(text.includes(test.profile.owner.displayName), "说明书未显示本人名字");
  assert.doesNotMatch(text, /草稿仅自己可见|本场需要|周末黑客松|@example\./);
  return paper;
}

async function visitor(browser, viewport, test, folder) {
  return withReview(browser, viewport, test, false, async (page) => {
    const before = test.requests.length;
    const path = "/p/" + test.profile.owner.handle;
    await page.goto(origin + path);
    await page.getByRole("button", { name: "复制链接" }).waitFor();
    await emptyVisitorContact(page);
    await documentReady(page, test);
    const label = "visitor-" + test.kind;
    const images = folder ? await sequence(page, folder, label, ".profile-document") : [];
    const calls = test.requests
      .slice(before)
      .filter((item) => item.path === test.pagePath && !item.signed);
    assert(calls.length >= 2, "应由公开站和浏览器分别核对公开版");
    await openSharePaper(page, origin + path);
    const paper = await documentReady(page, test);
    const metrics = await paper.evaluate(paperMetrics, textSamples(test.profile));
    return { path, images, metrics };
  });
}

async function save(page, test, folder) {
  const before = test.requests.length;
  const button = page.getByRole("button", { name: "保存长图", exact: true });
  const download = await savePlainImage(page, button);
  assert.equal(download.suggestedFilename(), "交集-" + test.profile.owner.displayName + ".png");
  const file = "download-" + test.kind + "-" + page.viewportSize().width + ".png";
  await download.saveAs(join(folder, file));
  assert.equal(await download.failure(), null);
  const checks = test.requests.slice(before).filter((item) => item.path === test.pagePath);
  assert(checks.filter((item) => !item.signed).length >= 2, "导出前后未复核公开版本");
  return file;
}

async function owner(browser, viewport, test, folder, exportImage) {
  return withReview(browser, viewport, test, true, async (page) => {
    const before = test.requests.length;
    await page.goto(origin + "/me");
    await page.locator(".paper-home").getByText("已发布的画像", { exact: true }).waitFor();
    await documentReady(page, test);
    const images = await sequence(page, folder, "owner-" + test.kind, ".profile-document");
    assert(test.requests.slice(before).some((row) => row.path === test.pagePath && row.signed));
    const file = exportImage ? await save(page, test, folder) : undefined;
    return { path: "/me", images, file };
  });
}

// 读取实际文件的像素，检查手机正文首段、作品和末段对应的位置，整块纯色或透明都会失败。
function artwork(image, metrics) {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const scale = width / metrics.width;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const contrast = ([x, y, w, h]) => {
    const box = [x, y, w, h].map((number) => Math.round(number * scale));
    const pixels = context.getImageData(...box).data;
    let edges = 0;
    for (let i = 4; i < pixels.length; i += 4) {
      if (pixels[i + 3] && Math.abs(pixels[i + 1] - pixels[i - 3]) > 28) edges++;
    }
    return edges / (pixels.length / 4);
  };
  return { width, height, regions: metrics.ranges.map((lines) => lines.map(contrast)) };
}

async function checkDownload(browser, viewport, folder, file, metrics) {
  const page = await browser.newPage({ viewport });
  try {
    await page.goto(pathToFileURL(join(folder, file)).href);
    const image = page.locator("img");
    await image.evaluate((item) => item.decode());
    const result = await image.evaluate(artwork, metrics);
    assert.equal(result.width, 1080);
    checkBrandedHeight(metrics.height, result.height);
    for (const lines of result.regions)
      assert(lines.length && lines.some((ratio) => ratio > 0.003), "长图对应段落为空，需复核");
    const opened = await shot(page, folder, file.split("-" + viewport.width)[0] + "-opened");
    return { ...result, opened };
  } finally {
    await page.close();
  }
}

export async function manualReview(browser, viewport, test, folder) {
  const guest = await visitor(browser, viewport, test, folder);
  const download = ["rich", "simple"].includes(test.kind);
  const self = await owner(browser, viewport, test, folder, download);
  if (!download) return { guest, self };
  const mobile =
    viewport.width === 390 ? guest : await visitor(browser, { width: 390, height: 844 }, test);
  assert(Math.abs(mobile.metrics.width - 390) <= 1, "手机说明书宽度偏离 390px");
  const result = await checkDownload(browser, viewport, folder, self.file, mobile.metrics);
  return { guest, self, result };
}
