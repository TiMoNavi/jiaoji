// node --import tsx apps/app/test/pages/phase3/handouts-pages.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { openFixtures } from "./backend.mjs";
import { outputFolder, shot, viewports } from "./capture.mjs";
import { button, film } from "./scenes/browser.mjs";
import { advance, site } from "./scenes/stage.mjs";
import { agendaPath, handoutsCase, paper, report, second } from "./handouts-fixtures.mjs";
import { authorize, cleanup, editSession, hostPage, withdraw } from "./handouts-moderation.mjs";

function context(scope, page) {
  const { state, folder, images } = scope;
  async function picture(name, target) {
    await page.bringToFront();
    await target.waitFor();
    await target.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
    const zones = ".ac-session,.ac-files,.ac-upload,.ec-handouts,.ec-sessions,.ec-panel";
    const wide = await page
      .locator(zones)
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
          .map((node) => node.className),
      );
    assert.deepEqual(wide, [], name + " 资料显示超宽");
    images.push(await shot(page, folder, "handouts-" + name));
  }
  return { page, state, picture };
}

async function schedule({ state, page }, favorites = false) {
  await page.bringToFront();
  await page.clock.setFixedTime(new Date(state.event.home.as_of));
  const destination = site + state.event.route + "#schedule";
  if (page.url() === destination) await page.reload();
  else await page.goto(destination);
  const sessions = page.locator(".ac-schedule");
  const selected = sessions.locator('[data-ac-target="' + report.id + '"]');
  await selected.getByText(report.description).waitFor();
  if (favorites) {
    await button(page, "我的收藏").click();
    assert.equal(await sessions.locator("[data-ac-target]").count(), 1);
    assert.equal(
      await button(selected, "收藏 " + report.title).getAttribute("aria-pressed"),
      "true",
    );
  }
  return selected;
}

async function introduction(ctx) {
  const { state, page, picture } = ctx;
  const selected = await schedule(ctx);
  await page.getByText(second.description).waitFor();
  assert.equal(await page.locator(".ac-files").count(), 0);
  await picture("intro", page.locator(".ac-schedule"));
  const star = button(selected, "收藏 " + report.title);
  await star.click();
  await page.getByText("已加入我的收藏", { exact: true }).waitFor();
  assert.deepEqual(state.favorites, [report.id]);
  assert(!state.calls.some(({ path }) => path === agendaPath + "/files"), "没有授权时不请求附件");
}

async function download(ctx, revision) {
  const { page, picture, state } = ctx;
  const selected = await schedule(ctx, true);
  const file = paper(revision);
  const target = button(selected, file.name);
  await target.waitFor();
  assert.equal(await selected.locator('input[type="file"]').count(), 0);
  assert.equal(await button(selected, "撤下附件").count(), 0);
  assert.equal(await selected.locator(".ac-files li").count(), 1);
  if (state.event.home.ended) await page.locator(".ac-intro").getByText("活动回顾").waitFor();
  await picture(revision === 1 ? "reading" : "favorites", selected);
  const [response] = await Promise.all([page.waitForEvent("download"), target.click()]);
  const stream = await response.createReadStream();
  const bytes = [];
  for await (const chunk of stream) bytes.push(chunk);
  assert.deepEqual(Buffer.concat(bytes), file.buffer);
  assert.equal(response.suggestedFilename(), file.name);
  assert.equal(
    response.url(),
    site + "/api" + agendaPath + "/files/" + state.files.at(-1).id + "/download",
  );
}

async function withdrawn(ctx, name) {
  const selected = await schedule(ctx, true);
  assert.equal(await selected.locator(".ac-files").count(), 0);
  await ctx.picture(name, selected);
}

async function play(scope, open) {
  const { state } = scope;
  const reader = context(scope, await open("member"));
  await introduction(reader);
  const owner = context(scope, await open("host"));
  const host = await hostPage(owner);
  await authorize(host, 1);
  await editSession(host);
  await download(reader, 1);
  await withdraw(host);
  await withdrawn(reader, "withdrawn");
  await authorize(host, 2);
  assert.notEqual(state.files[0].entry_id, state.files[1].entry_id);
  advance(state, 4);
  await download(reader, 2);
  await cleanup(owner);
  await withdrawn(reader, "after-withdrawal");
  assert.deepEqual(
    state.downloads,
    state.files.map((file) => file.id),
  );
}

export async function reviewHandouts(browser, fixtures, viewport, folder) {
  const state = await handoutsCase();
  const images = [];
  const scope = { browser, fixtures, viewport, folder, state, images };
  await film(scope, { name: "handouts-pages", play: ({ open }) => play(scope, open) });
  assert.equal(new Set(images).size, images.length);
  return {
    source: "本机真实页面，使用虚构讲者、报告与模拟文件服务。下载后核对了文件内容。",
    viewport,
    changes: state.changes,
    downloads: state.downloads.length,
    images,
  };
}

async function run() {
  const [directory, width = "both"] = process.argv.slice(2);
  assert(["390", "1440", "both"].includes(width));
  const folder = await outputFolder(directory);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of viewports) {
        if (width !== "both" && String(viewport.width) !== width) continue;
        const result = await reviewHandouts(browser, fixtures, viewport, folder);
        await writeFile(
          join(folder, "handouts-" + viewport.width + ".json"),
          JSON.stringify(result, null, 2) + "\n",
        );
        console.info("讲者资料", viewport.width, result.images.length);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run();
