/** 本机真实页面。刷卡不调模型，云朵回答和星球简卡沿用第二轮虚构材料的实测记录。 */
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { openFixtures } from "../backend.mjs";
import { outputFolder, viewports } from "../capture.mjs";
import { film } from "../scenes/browser.mjs";
import { searchState } from "./search-state.mjs";
import { checkPlanet } from "./planet-checks.mjs";
import { findEvidence } from "./find-materials.mjs";
import { askCloud, conversation, hints, openCards, photos } from "./search-pages.mjs";

const [directory, input, size = "both", mode = "both"] = process.argv.slice(2);

function play(folder, route) {
  return async ({ state, open, record }) => {
    const page = await open("member");
    const snap = photos(page, folder);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openCards(page, state, snap);
    if (route === "steps") {
      await askCloud(page, state.data, snap);
      await checkPlanet(page, state, snap);
      await hints(page, state, snap);
      return;
    }
    if (page.viewportSize().width === 390 && route === "film")
      return record(page, () => conversation(page, state, snap));
    await conversation(page, state, snap);
  };
}

async function exercise(browser, fixtures, data, folder, viewport, route) {
  const state = await searchState(data);
  const scope = { browser, fixtures, state, folder, viewport };
  const name = route === "steps" ? "shortcuts" : "planet";
  const movie = await film(scope, { name, play: play(folder, route) });
  assert(state.thread && !state.application);
  const turns = state.calls.filter(
    ({ method, path }) => method === "POST" && path.endsWith("/turns"),
  );
  assert.deepEqual(
    turns.map(({ path }) => path),
    ["/conversations/" + state.thread + "/turns"],
  );
  console.info(
    "通过",
    viewport.width,
    name,
    movie?.seconds ?? "",
    state.lookups.length,
    "次详情核对",
  );
}

async function run() {
  const folder = await outputFolder(directory);
  const data = await findEvidence(input);
  const screens = viewports.filter((v) => size === "both" || String(v.width) === size);
  if (!screens.length || !["steps", "film", "preview", "both"].includes(mode))
    throw new Error("请选择 390、1440 或 both，以及 steps、preview、film 或 both");
  const browser = await chromium.launch({
    channel: "chrome",
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of screens) {
        for (const route of mode === "both" ? ["steps", "film"] : [mode])
          await exercise(browser, fixtures, data, folder, viewport, route);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}
await run();
