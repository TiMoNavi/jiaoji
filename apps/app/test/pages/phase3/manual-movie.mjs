// node --import tsx apps/app/test/pages/phase3/manual-movie.mjs <仓库外目录> <已授权的本机证据目录> [390|1440|both]
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { fixtureCookie, openFixtures } from "./backend.mjs";
import { outputFolder, ready, shot, viewports } from "./capture.mjs";
import { evidenceFor } from "./manual-evidence.mjs";
import { prepareManual } from "./manual-state.mjs";
import { interview } from "./manual-interview.mjs";
import { button, click, film, pause, show } from "./scenes/browser.mjs";
import { site } from "./scenes/stage.mjs";

const [directory, source, width = "both"] = process.argv.slice(2);
const sizes = viewports.filter((view) => width === "both" || String(view.width) === width);
assert(sizes.length);
const folder = await outputFolder(directory);
const evidence = await evidenceFor(source);

async function readPage(page, scope, label, images) {
  const paper = scope.locator(".profile-document").first();
  await paper.waitFor();
  await ready(page);
  const visible = await paper.innerText();
  assert.match(visible, /转弯手环/);
  assert.match(visible, /桥下的十分钟/);
  assert.doesNotMatch(visible, /@|林禾的两件作品.txt/);
  const scroll = label === "owner" ? scope.locator(".paper-scroll") : page.locator("html");
  await scroll.evaluate((node) => node.scrollTo(0, 0));
  for (let i = 1; i <= 12; i++) {
    await pause(page, 1180);
    images.push(await shot(page, folder, "manual-" + label + "-" + i));
    const more = await scroll.evaluate((node) => {
      if (node.scrollTop + node.clientHeight >= node.scrollHeight - 1) return false;
      node.scrollBy({ top: node.clientHeight * 0.8, behavior: "smooth" });
      return true;
    });
    if (!more) return;
    await page.waitForTimeout(430);
  }
  throw Error("请检查主页滚动范围");
}

async function openFull(page, images) {
  const published = page.getByRole("dialog", { name: "发布好了" });
  await click(button(published, "完整画像"));
  const full = page.getByRole("dialog", { name: "林禾的画像" });
  await readPage(page, full, "owner", images);
  await click(button(full, "关闭画像"));
  await published.waitFor();
  return published;
}

async function saveAndCopy(page, published, state) {
  const before = state.publicReads;
  const trigger = button(published, "保存长图");
  await show(page, trigger, 900);
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 45000 }),
    click(trigger),
  ]);
  const name = "manual-export-" + page.viewportSize().width + ".png";
  await download.saveAs(join(folder, name));
  assert.equal(await download.failure(), null);
  assert.equal(download.suggestedFilename(), "交集-林禾.png");
  const bytes = await readFile(join(folder, name));
  assert.equal(bytes.readUInt32BE(16), 1080);
  assert(bytes.readUInt32BE(20) > 1080);
  assert(state.publicReads >= before + 2, "导出前后均需重新核对公开授权");
  await pause(page, 1000);
  const [receipt] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        new URL(res.url()).pathname.endsWith("/sharing/actions"),
    ),
    click(button(published, "复制链接")),
  ]);
  assert(receipt.ok(), "复制成功后应收到反馈回执");
  await button(published, "已复制").waitFor();
  assert(state.answer.copied);
  const link = await page.evaluate(() => window.exampleLink);
  assert.equal(link, site + "/p/" + state.data.person.handle);
  await pause(page, 900);
  return { name, height: bytes.readUInt32BE(20), link };
}

// 新窗口原样展示实际下载的 PNG，只按手机宽度缩放，便于与访客版对照。
async function inspectDownload(view, result, focus, images) {
  const file = await readFile(join(folder, result.name));
  const source = file.toString("base64");
  await view.setContent(
    '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#eef0f4"><img alt="下载的长图" style="display:block;width:min(100%,470px);margin:auto" src="data:image/png;base64,' +
      source +
      '"></body>',
  );
  const img = view.getByAltText("下载的长图");
  await img.evaluate((node) => node.decode());
  await focus(view);
  await pause(view, 1480);
  images.push(await shot(view, folder, "manual-saved"));
  await view.evaluate(() =>
    window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }),
  );
  await pause(view, 1540);
}

async function visit(guest, result, focus, state, images) {
  assert.equal((await guest.context().cookies()).length, 0);
  await guest.goto(result.link);
  await button(guest, "复制链接").waitFor();
  await focus(guest);
  await readPage(guest, guest, "visitor", images);
  const metadata = guest.locator('meta[property="og:image"]');
  const picture = state.data.publicPage.profile.owner.avatar.src;
  assert.equal(await metadata.getAttribute("content"), site + picture);
  const og = (name) => guest.locator('meta[property="og:' + name + '"]').getAttribute("content");
  assert.equal(await og("title"), state.data.person.displayName);
  assert.match(await og("description"), /转弯提示/);
  assert.equal(await og("url"), result.link);
  assert(state.api.requests.some((row) => !row.signed && row.path === state.api.pagePath));
}

async function enter(page, state) {
  await page.context().addCookies([{ ...fixtureCookie, url: site }]);
  await page.addInitScript(() => {
    // 使用独立剪贴板，防止测试覆盖本人的电脑剪贴板。
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          window.exampleLink = value;
        },
      },
    });
  });
  await page.goto(site + state.event.route);
  await page.locator(".mh-profile").waitFor();
  await ready(page);
  await click(page.locator(".mh-profile"));
  await button(page, "先交资料").waitFor();
  assert.equal(new URL(page.url()).searchParams.get("event"), state.data.eventId);
}

async function play({ state, open, record }) {
  const page = await open("member");
  const guest = await open("visitor", false);
  const view = await open("download", false);
  const images = [];
  const snap = async (id) => images.push(await shot(page, folder, "manual-" + id));
  let result;
  try {
    await enter(page, state);
    const video = await record(page, async ({ focus }) => {
      await interview(page, state, snap);
      const published = await openFull(page, images);
      result = await saveAndCopy(page, published, state);
      await inspectDownload(view, result, focus, images);
      await visit(guest, result, focus, state, images);
    });
    return { images, video, result, quickMs: state.quickMs };
  } catch (error) {
    console.error(
      "手册步骤",
      images.at(-1),
      state.calls.slice(-4).map((item) => item.path),
    );
    throw error;
  }
}

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  args: ["--host-resolver-rules=MAP event.jiaoji.test ~NOTFOUND"],
});
try {
  const fixtures = await openFixtures(browser);
  try {
    for (const viewport of sizes) {
      const state = await prepareManual(browser, structuredClone(evidence));
      const result = await film(
        { browser, fixtures, viewport, folder, state },
        { name: "03-manual", play },
      );
      console.info("已核对三轮原始答复和长图", result.video, result.result.height, result.quickMs);
      await writeFile(
        join(folder, "manual-" + viewport.width + ".json"),
        JSON.stringify(result, null, 2),
      );
    }
  } finally {
    fixtures.close();
  }
} finally {
  await browser.close();
}
