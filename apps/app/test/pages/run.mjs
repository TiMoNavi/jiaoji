// 使用真实页面和本地响应。基线文件只写到仓库外，不提交截图。
import { chromium } from "playwright";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { configureMember } from "./member-home.mjs";
import { cases } from "./actions.mjs";
import { date } from "./fixtures.mjs";
import { setup, origin, mockBackend, finish } from "./backend.mjs";
import { samePicture } from "./pixels.mjs";
import assert from "node:assert/strict";

const [mode, output, selection = "", widthArg = "390,1440"] = process.argv.slice(2);
assert(
  output && ["record", "compare"].includes(mode),
  "run.mjs record|compare <基线目录> [页面名称] [宽度]",
);
const root = resolve(output);
const failures = [];
const only = selection && selection !== "all" ? selection.split(",") : [];
const tests = cases.filter(([name]) => !only.length || only.includes(name));
const folder = mode === "record" ? root : join(root, "repeat");
await mkdir(folder, { recursive: true });
assert(tests.length > 0);
assert.equal(new Set(cases.map(([key]) => key)).size, 20);

async function waitForIntro(page, url) {
  if (url === "/chat") {
    return page.getByRole("button", { name: "让小云来访谈", exact: true }).first().waitFor();
  }
  if (url === "/find") {
    const planet = page.locator('.find-planet[data-ready="true"]');
    await planet.getByText("我是活动助手。可以问我活动安排", { exact: false }).waitFor();
    return planet.getByRole("group", { name: "试试这样问" }).waitFor();
  }
  if (url !== "/organizer/new/chat") return;
  // 标题比建议短语先出来。等竖向入场完成，再把横向循环固定到同一帧。
  await page.waitForFunction(() => {
    const stream = document.querySelector(".tp-stream");
    if (!stream?.querySelector(".tp-phrase")) return false;
    const style = getComputedStyle(stream);
    return style.opacity === "1" && new DOMMatrixReadOnly(style.transform).m42 === 0;
  });
}

async function ready(page, url, phrase) {
  await page.goto(origin + url, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction((text) => document.body.innerText.includes(text), phrase);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      [...document.images]
        .filter((i) => i.loading !== "lazy")
        .map((i) => i.decode().catch(() => {})),
    );
  });
  if (url === "/events")
    await page.locator(".mv-poster-skel").first().waitFor({ state: "detached" });
  // 渐变按设备计算一帧，开场文字有 400 毫秒延迟后再淡入。只冻结循环动效，保留所有内容。
  await page.waitForTimeout(
    url === "/" ? 4650 : url === "/start" || url === "/register" ? 3400 : 2200,
  );
  await waitForIntro(page, url);
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (const svg of document.querySelectorAll("svg")) {
      svg.pauseAnimations();
      svg.setCurrentTime(0);
    }
    for (const a of document.getAnimations()) {
      if (a.effect?.getTiming().iterations === Infinity) {
        a.pause();
        a.currentTime = 0;
      }
    }
    await new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)));
  });
}

async function loginStill(browser, viewport, url, phrase) {
  const preview = await browser.newPage({ viewport, javaScriptEnabled: false });
  try {
    await preview.goto(origin + url);
    await preview.getByText(phrase, { exact: false }).waitFor();
    return await preview.screenshot();
  } finally {
    await preview.close();
  }
}

async function capture(browser, viewport, page, url, phrase, hold) {
  if (hold === "login") return loginStill(browser, viewport, url, phrase);
  await ready(page, url, phrase);
  return page.screenshot({ animations: "disabled", caret: "hide", timeout: 18000 });
}

async function structure(page, file, hold) {
  if (hold === "login") return; // 登录静态屏另在无脚本上下文截取，随后验证真实跳转。
  const data = await page.evaluate(() => {
    const elements = [...document.querySelectorAll("main h1, main h2, button, input, textarea, a")];
    const controls = elements
      .filter((n) => n.offsetWidth && n.offsetHeight)
      .map((n) => [
        n.tagName,
        n.getAttribute("aria-label"),
        n.getAttribute("placeholder"),
        n.disabled ?? false,
        n.offsetLeft,
        n.offsetTop,
        n.offsetWidth,
        n.offsetHeight,
      ]);
    return { controls, text: document.body.innerText.replace(/\s+/g, " ").trim() };
  });
  const json = JSON.stringify(data, null, 2);
  await writeFile(join(folder, file + ".json"), json);
  if (mode === "compare" && json !== (await readFile(join(root, file + ".json"), "utf8")))
    failures.push("content " + file);
}

async function reportFailure(test, file, e) {
  const { page } = test;
  failures.push(file);
  console.error(
    file,
    e.message.slice(0, 290),
    test.errors.slice(0, 2),
    [...test.missing].slice(0, 4),
  );
  if (!page.isClosed()) {
    console.error(
      (
        await page
          .locator("body")
          .innerText({ timeout: 900 })
          .catch(() => "")
      ).slice(0, 160),
    );
    test.resume();
    await page.close();
  }
}

async function inspect(browser, viewport, row) {
  const [key, url, phrase, action, hold] = row;
  const file = key + "-" + viewport.width + ".png";
  const test = await setup(browser, viewport, hold);
  if (key === "discover" || key === "find") await configureMember(test, () => true, key === "find");
  if (key === "find") test.data["/me"] = { ...test.data["/me"], profile_published_at: date };
  const { page } = test;
  try {
    const shot = await capture(browser, viewport, page, url, phrase, hold);
    await writeFile(join(folder, file), shot);
    await structure(page, file, hold);
    if (
      mode === "compare" &&
      !(await samePicture(browser, shot, await readFile(join(root, file)), file))
    )
      failures.push("diff " + file);
    await action(test);
    await finish(test);
    console.info("ok", file);
  } catch (e) {
    await reportFailure(test, file, e);
  }
}

const server = await mockBackend();
try {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
    headless: true,
  });
  try {
    const jobs = widthArg.split(",").flatMap((value) =>
      tests.map((row) => [
        {
          width: Number(value),
          height: value === "390" ? 844 : 900,
        },
        row,
      ]),
    );
    async function next() {
      while (jobs.length) await inspect(browser, ...jobs.shift());
    }
    await Promise.all([next(), next(), next()]);
  } finally {
    await browser.close();
  }
} finally {
  server.close();
}
if (failures.length) {
  console.error(failures);
  process.exitCode = 1;
}
