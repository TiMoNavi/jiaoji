import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { outputFolder, viewports } from "./capture.mjs";

const runFile = promisify(execFile);
const limits = { windowsHide: true, timeout: 180000, maxBuffer: 1024 * 1024 };
const codec = ["-c:v", "libx264", "-threads", "1", "-preset", "veryfast", "-crf", "18"];
const format = [
  "-an",
  "-vf",
  "fps=25,scale=in_range=full:out_range=tv,format=yuv420p",
  "-color_range",
  "tv",
  "-movflags",
  "+faststart",
  "-map_metadata",
  "-1",
];

export async function inspectMovie(file, viewport) {
  const fields = "format=duration:stream=codec_type,codec_name,pix_fmt,width,height,nb_frames";
  const args = ["-v", "error", "-show_entries", fields, "-of", "json", file];
  const { stdout } = await runFile("ffprobe", args, limits);
  const { streams, format } = JSON.parse(stdout);
  assert.equal(streams.length, 1, "只允许一条静音视频流");
  const { codec_type, codec_name, pix_fmt, width, height, nb_frames } = streams[0];
  assert.deepEqual([codec_type, codec_name, pix_fmt], ["video", "h264", "yuv420p"]);
  assert.deepEqual({ width, height }, viewport);
  const seconds = Number(format.duration);
  assert(Number(nb_frames) > 1 && seconds > 0 && seconds <= 120, "录屏为空或超过 120 秒");
  return { width, height, seconds, frames: Number(nb_frames) };
}

async function encode({ frames, directory, viewport, finished }) {
  assert(frames.length > 1, "未收到有效的连续画面");
  const lines = frames.flatMap(({ file, when }, i) => {
    const next = frames[i + 1]?.when ?? finished;
    return ["file " + file, "duration " + ((next - when) / 1000).toFixed(6)];
  });
  // concat 要重复最后一帧才能保留它在屏幕上的实际停留时间。
  lines.push("file " + frames.at(-1).file);
  await writeFile(join(directory, "frames.txt"), lines.join("\n") + "\n");
  const input = ["-v", "error", "-nostdin", "-f", "concat", "-safe", "1", "-i", "frames.txt"];
  const file = join(directory, "result.mp4");
  await runFile("ffmpeg", [...input, ...codec, ...format, file], { ...limits, cwd: directory });
  const info = await inspectMovie(file, viewport);
  return { file, info };
}

function register(session, state, pending) {
  const receive = async ({ data, sessionId }) => {
    const when = performance.now();
    if (when - state.started > 120000) throw Error("录屏超过 120 秒，请缩短操作流程");
    const file = "frame-" + state.frames.length + ".jpg";
    state.frames.push({ file, when });
    const write = writeFile(join(state.directory, file), Buffer.from(data, "base64"));
    await Promise.all([write, session.send("Page.screencastFrameAck", { sessionId })]);
  };
  const listener = (frame) => {
    const task = receive(frame).catch((error) => {
      state.failure ??= error;
    });
    pending.add(task);
    task.finally(() => pending.delete(task));
  };
  session.on("Page.screencastFrame", listener);
  return () => session.off("Page.screencastFrame", listener);
}

async function capture(page, state) {
  assert.deepEqual(page.viewportSize(), state.viewport, "换角色时请保持视口尺寸相同");
  await page.bringToFront();
  const session = await page.context().newCDPSession(page);
  const pending = new Set();
  const unsubscribe = register(session, state, pending);
  const { width: maxWidth, height: maxHeight } = state.viewport;
  const options = { format: "jpeg", quality: 94, maxWidth, maxHeight, everyNthFrame: 1 };
  await session.send("Page.startScreencast", options);
  return async () => {
    try {
      if (!page.isClosed()) await session.send("Page.stopScreencast");
    } finally {
      unsubscribe();
      await Promise.all(pending);
      if (!page.isClosed()) await session.detach();
    }
  };
}

async function record(initial, state, flow) {
  let stop = await capture(initial, state);
  const focus = async (page) => {
    await stop();
    stop = undefined;
    stop = await capture(page, state);
  };
  try {
    await flow({ focus });
    state.finished = performance.now();
  } finally {
    await stop?.();
  }
  if (state.failure) throw state.failure;
  assert(state.finished - state.started <= 120000, "操作总时长已超过 120 秒");
}

// 只收正在展示的真实浏览器帧。需要另一位参与者时在脚本中 await focus(otherPage)。
export async function recordFlow(page, folder, name, flow) {
  assert(/^[a-z0-9-]+$/.test(name));
  const viewport = page.viewportSize();
  assert(
    viewports.some((size) => size.width === viewport.width && size.height === viewport.height),
  );
  const target = await outputFolder(folder);
  const directory = await mkdtemp(join(target, "frames-"));
  assert.equal(dirname(directory), target);
  try {
    const state = { viewport, directory, frames: [], started: performance.now() };
    await record(page, state, flow);
    const { file, info } = await encode(state);
    const result = name + "-" + viewport.width + ".mp4";
    await copyFile(file, join(target, result));
    return { file: result, ...info };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
