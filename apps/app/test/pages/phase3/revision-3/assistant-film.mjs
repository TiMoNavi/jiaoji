/** 只在手机录制。网页来自本机 Next，使用同一份已核对的虚构模型答复，禁止外部网络。 */
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { openFixtures } from "../backend.mjs";
import { outputFolder, viewports } from "../capture.mjs";
import { film } from "../scenes/browser.mjs";
import { ask, goHome, reviewEveryRow } from "./assistant-pages.mjs";
import { assistantSession } from "./assistant-session.mjs";
import { readAssistant } from "./assistant-source.mjs";

const [directory, input, size = "both", mode = "preview"] = process.argv.slice(2);
assert(["390", "1440", "both"].includes(size) && ["film", "preview"].includes(mode));

async function walk(options, published) {
  const { folder, source, viewport } = options;
  const state = await assistantSession(source, published);
  const recording = mode === "film" && viewport.width === 390 && published;
  const play = async ({ open, record }) => {
    const page = await open("member");
    const scope = { page, state, folder, wait: recording ? 1450 : 180 };
    const entrance = await goHome(scope);
    const run = () => ask(scope, entrance);
    const info = recording ? await record(page, run) : await run();
    if (published) await reviewEveryRow(scope);
    return info;
  };
  const movie = await film({ ...options, state }, { name: "assistant", play });
  assert(state.thread && state.sent === (published ? 5 : 1));
  const turns = state.calls.filter((c) => c.path.endsWith("/turns"));
  assert(
    turns.length === state.sent &&
      turns.every((c) => c.path === "/conversations/" + state.thread + "/turns"),
  );
  console.info(
    "通过",
    viewport.width,
    state.sent,
    "轮对话",
    state.reads,
    "次图表核对",
    movie?.seconds ?? "",
  );
}

async function main() {
  const folder = await outputFolder(directory);
  const source = await readAssistant(input);
  const browser = await chromium.launch({
    channel: "chrome",
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of viewports) {
        if (size !== "both" && size !== String(viewport.width)) continue;
        for (const published of [false, true])
          await walk({ folder, source, browser, fixtures, viewport }, published);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

await main();
