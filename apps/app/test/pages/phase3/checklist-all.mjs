// node --import tsx apps/app/test/pages/phase3/checklist-all.mjs <仓库外目录> [390|1440|both]
// 复用本机的产品页。仅响应虚构资料的读写，不开接口端口、不提交任何模型请求。
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { origin } from "./backend.mjs";
import { outputFolder, reviewPage, shot, viewports } from "./capture.mjs";
import { makeMedia } from "./media.mjs";
import { scenario } from "./checklist-state.mjs";
import { intercept } from "./checklist-api.mjs";
import {
  linkChoice,
  interestOnly,
  choosePhotos,
  removePhoto,
  manualQuestions,
  returningMember,
} from "./checklist-actions.mjs";
import { readers, reissue } from "./checklist-preview.mjs";

const [directory, width = "both"] = process.argv.slice(2);
const sizes = viewports.filter((view) => width === "both" || String(view.width) === width);
assert(sizes.length, "请选择 390、1440 或 both");
const folder = await outputFolder(directory);

function snapshots(page, state, images) {
  return async (name, target) => {
    if (state.failure) throw state.failure;
    if (target) {
      await target.waitFor();
      await target.evaluate((node) =>
        node.scrollIntoView({ block: "center", behavior: "instant" }),
      );
    }
    await page.mouse.move(1, 1);
    const body = await page.locator("body").innerText();
    assert.doesNotMatch(body, /127\.0\.0\.1|localhost|[a-z]:\\/i);
    assert.equal(await page.locator(".iv-thread:not([hidden])").count(), 0);
    images.push(await shot(page, folder, "checklist-" + name));
  };
}

function monitor(page, state, errors) {
  page.on("console", (message) => {
    if (message.type() !== "error" || !/^Failed to load resource: .*503\b/.test(message.text()))
      return;
    if (message.location().url !== origin + "/api/me/profile/publish?event_id=" + state.eventId)
      return;
    const index = errors.indexOf("控制台错误 " + message.text().slice(0, 120));
    if (index !== -1 && state.failures[0] === 503) {
      errors.splice(index, 1);
      state.failures.shift();
    }
  });
}

async function revise(scope) {
  await choosePhotos(scope);
  await readers(scope);
  await removePhoto(scope);
  await reissue(scope);
}

async function run(browser, viewport, media, kind, flow) {
  const state = await scenario(kind, media);
  const { page, errors } = await reviewPage(browser, viewport, { signed: true, when: state.when });
  const images = [];
  try {
    monitor(page, state, errors);
    await intercept(page, state);
    const query = "?event=" + state.eventId + (kind === "return" ? "&step=review" : "");
    await page.goto(origin + "/chat" + query);
    await flow({ page, state, take: snapshots(page, state, images) });
    assert.deepEqual(errors, []);
    assert(!state.calls.some((call) => call.path.includes("/conversations/")));
    if (state.failure) throw state.failure;
    console.info(viewport.width, kind, "手填界面已核对", images.length);
    return {
      kind,
      images,
      photos: state.photos,
      publications: state.publications.map((row) => row.public_page),
    };
  } catch (error) {
    console.error("手填检查", viewport.width, kind, images.at(-1), state.calls.slice(-4), errors);
    throw state.failure ?? error;
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  headless: true,
  args: ["--host-resolver-rules=MAP event.jiaoji.test ~NOTFOUND"],
});
try {
  const media = await makeMedia(browser);
  for (const viewport of sizes) {
    const records = [];
    for (const [kind, flow] of [
      ["link", linkChoice],
      ["manual", manualQuestions],
      ["again", returningMember],
      ["interest", interestOnly],
      ["return", revise],
    ])
      records.push(await run(browser, viewport, media, kind, flow));
    const result = { viewport, source: "本机手填虚构资料，未调用模型", records };
    await writeFile(
      join(folder, "checklist-" + viewport.width + ".json"),
      JSON.stringify(result, null, 2),
    );
  }
} finally {
  await browser.close();
}
