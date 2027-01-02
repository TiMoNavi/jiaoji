// node --import tsx apps/app/test/pages/phase3/host-movie.mjs <仓库外目录> <仓库外起草结果.json> [390|1440|both]
// 录屏 01 使用真实产品页面、本机虚构活动和指定的 DeepSeek 已有答复，不重发模型请求。
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { openFixtures } from "./backend.mjs";
import { outputFolder, ready, shot, viewports } from "./capture.mjs";
import { button, click, film, link, pause, show } from "./scenes/browser.mjs";
import { accounts, site, stage } from "./scenes/stage.mjs";
import { invitationCode } from "./scenes/scan.mjs";
import { attachHost, readDraft } from "./host-movie-data.mjs";
import { createDraft, prepareVenue } from "./host-movie-form.mjs";

const [directory, source, width = "both"] = process.argv.slice(2);
const sizes = viewports.filter((view) => width === "both" || String(view.width) === width);
assert(sizes.length, "屏宽请选择 390、1440 或 both。");
const draft = await readDraft(source);
const folder = await outputFolder(directory);

// 仅首次打开空白对话时，预览接口用 404 表示尚无草稿。其余错误仍由 film 检查。
function emptyPreview(state, page) {
  const actor = state.actors.find((item) => item.page === page);
  page.on("console", (message) => {
    if (message.type() !== "error" || !state.emptyPreviews.has(message.location().url)) return;
    if (!/^Failed to load resource: .*404\b/.test(message.text())) return;
    const index = actor.errors.indexOf("控制台错误 " + message.text().slice(0, 120));
    if (index !== -1) actor.errors.splice(index, 1);
  });
}

async function publish(page, state, snap) {
  const publish = button(page, "发布活动");
  await show(page, publish, 1650);
  await snap("ready");
  await click(publish);
  const confirm = button(page, "确认发布");
  await show(page, confirm, 1600);
  assert.equal(state.owned.status, "draft");
  await snap("confirm");
  await click(confirm);
  await button(page, "海报与二维码").waitFor();
  assert.equal(state.owned.status, "published");
  const poster = page.locator(".org-poster");
  assert.equal(await poster.locator("strong").innerText(), state.owned.code);
  await show(page, poster, 1850);
  await snap("published");
}

async function downloadPoster(page, poster, image) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    click(link(poster, "下载图片")),
  ]);
  const name = "host-poster-" + page.viewportSize().width + ".png";
  assert.equal(await download.failure(), null);
  const bytes = await readFile(await download.path());
  assert.equal(bytes.subarray(1, 4).toString(), "PNG");
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1080, 1920]);
  const source = await image.getAttribute("src");
  assert(source.startsWith("data:image/png;base64,"));
  assert(bytes.equals(Buffer.from(source.split(",")[1], "base64")), "下载图片与海报预览不一致");
  await download.saveAs(join(folder, name));
  return name;
}

async function share(page, state, snap) {
  await click(button(page, "海报与二维码"));
  const poster = page.getByRole("dialog", { name: "活动海报", exact: true });
  const image = poster.locator("img");
  await image.waitFor();
  await pause(page, 2300);
  await snap("download");
  const address = await invitationCode(image, state.event.route);
  assert.equal(address, site + "/e/" + state.owned.code);
  const file = await downloadPoster(page, poster, image);
  await pause(page, 1600);
  return { address, file };
}

async function verifyDestination(open, poster, event) {
  // 在录像结束后用另一个已登录但未入场的虚构账号核对二维码落点。
  const page = await open("member");
  await page.goto(poster.address);
  await button(page, "立即报名").waitFor();
  await ready(page);
  assert.equal(page.url(), poster.address);
  assert.equal(await page.locator("h1").innerText(), event.info.title);
  assert.equal(await page.locator(".ev-invite-code").innerText(), event.code);
}

async function play({ state, open, record }) {
  const page = await open("host");
  emptyPreview(state, page);
  await page.goto(site + "/organizer/new");
  await button(page, "直接填表").waitFor();
  await ready(page);
  const images = [];
  const snap = async (name) => images.push(await shot(page, folder, "host-" + name));
  let poster;
  // scenes/browser 的 record 统一走 movie.mjs，实际采集浏览器帧并验证 120 秒上限。
  const video = await record(page, async () => {
    await createDraft(page, state, snap);
    await prepareVenue(page, snap);
    await publish(page, state, snap);
    poster = await share(page, state, snap);
  });
  await verifyDestination(open, poster, state.owned);
  assert(state.proposed);
  assert.equal(state.calls.filter((call) => call.method !== "GET").length, 7);
  return { video, images, poster: poster.file, checkedInvitation: true };
}

async function run(browser, fixtures) {
  const evidence = [];
  for (const viewport of sizes) {
    const state = attachHost(await stage([0], null), draft, accounts);
    const scope = { browser, fixtures, state, folder, viewport };
    const result = await film(scope, { name: "01-host", play });
    evidence.push(result);
    console.info("建场、开板块、发布与海报核对通过", viewport.width, result.video.seconds, "秒");
  }
  await writeFile(
    join(folder, "01-host-" + width + ".json"),
    JSON.stringify(evidence, null, 2) + "\n",
  );
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
try {
  const fixtures = await openFixtures(browser);
  try {
    await run(browser, fixtures);
  } finally {
    fixtures.close();
  }
} finally {
  await browser.close();
}
