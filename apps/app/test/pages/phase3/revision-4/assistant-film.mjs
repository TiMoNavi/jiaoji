/**
 * PAGE_TEST_EXAMPLE=1，按 phase3 本机走查的端口启动 Next 后，用 tsx 运行本文件。
 * 参数依次为仓库外的输出目录、核准的四问文件、both/390/1440、preview/film。
 * 录的是实际页面和已核对的整轮回复。不会再次访问模型或模拟模型耗时。
 */
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { openFixtures, origin } from "../backend.mjs";
import { outputFolder, viewports } from "../capture.mjs";
import { film } from "../scenes/browser.mjs";
import { site } from "../scenes/stage.mjs";
import { entrance, reviewEveryRow, walk } from "./assistant-pages.mjs";
import { assistantSession } from "./assistant-session.mjs";
import { readAssistant } from "./assistant-source.mjs";

const [directory, input, size = "both", mode = "preview"] = process.argv.slice(2);
assert(["390", "1440", "both"].includes(size) && ["film", "preview"].includes(mode));
assert(origin === site, "请设置 PAGE_TEST_EXAMPLE=1，使用本机示例站");

async function run(options) {
  const { source, viewport, folder } = options;
  const state = await assistantSession(source);
  const recording = viewport.width === 390 && mode === "film";
  const play = async ({ open, record }) => {
    const page = await open("member");
    const scope = { page, state, folder, recording, wait: recording ? 1550 : 180 };
    const link = await entrance(scope);
    const flow = () => walk(scope, link);
    const info = recording ? await record(page, flow) : await flow();
    await reviewEveryRow(scope);
    return info;
  };
  const movie = await film({ ...options, state }, { name: "assistant", play });
  assert(state.thread && state.sent === 4);
  const turns = state.calls.filter((c) => c.path.endsWith("/turns"));
  assert(
    turns.length === 4 &&
      turns.every((c) => c.path === "/conversations/" + state.thread + "/turns"),
  );
  const access = state.calls.filter((c) => c.path.endsWith("/access"));
  assert(
    access.length >= 7 &&
      access.every(
        (c) => c.method === "GET" && c.path === "/conversations/" + state.thread + "/access",
      ),
  );
  assert(state.reads.every((count, i) => count > source.charts[i].rows.length));
  if (recording) assert(movie && Math.abs(movie.frames - movie.seconds * 25) <= 1);
  console.info(
    "助手四问通过",
    viewport.width,
    "会话复核次数",
    access.length,
    "图表复核次数",
    state.reads,
    movie?.seconds ?? "",
  );
}

async function main() {
  const source = await readAssistant(input);
  const folder = await outputFolder(directory);
  const browser = await chromium.launch({
    channel: "chrome",
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of viewports) {
        if (size !== "both" && size !== String(viewport.width)) continue;
        await run({ folder, source, browser, fixtures, viewport });
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

await main();
