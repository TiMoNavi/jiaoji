import assert from "node:assert/strict";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { fixtureCookie, origin } from "./backend.mjs";

export const viewports = [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
];

function outside(base, path) {
  const part = relative(base, path);
  return isAbsolute(part) || part.startsWith(".." + sep);
}

export async function outputFolder(folder) {
  assert(folder, "请指定仓库外的证据目录");
  const root = fileURLToPath(new URL("../../../../../", import.meta.url));
  const target = resolve(folder);
  assert(outside(root, target), "证据只保存在仓库外");
  await mkdir(target, { recursive: true });
  assert(outside(await realpath(root), await realpath(target)), "证据目录不能指向代码树");
  return target;
}

export async function reviewPage(browser, viewport, options = {}) {
  const page = await browser.newPage({
    viewport,
    hasTouch: viewport.width === 390,
    isMobile: viewport.width === 390,
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    serviceWorkers: "block",
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
  });
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(90000);
  if (options.when) await page.clock.setFixedTime(new Date(options.when));
  if (options.signed) await page.context().addCookies([fixtureCookie]);
  const errors = [];
  page.on("pageerror", (error) => errors.push("页面异常 " + error.name));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push("控制台错误 " + message.text().slice(0, 120));
  });
  await page.context().route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && !/^\/(dev|mock-media|preview-assets)(\/|$)/.test(url.pathname))
      return route.continue();
    errors.push("拒绝非本机产品资源");
    return route.abort();
  });
  return { page, errors };
}

export async function ready(page) {
  await page.waitForFunction(() => {
    const visible = [...document.images].filter((image) => {
      const box = image.getBoundingClientRect();
      return box.width && box.height && box.top < window.innerHeight && box.bottom > 0;
    });
    return visible.every((image) => image.complete && image.naturalWidth);
  });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
}

export async function checkLayout(page) {
  const layout = await page.evaluate(() => {
    const nonempty = (item) => item.clientWidth > 0 && item.scrollWidth > item.clientWidth + 1;
    const zones = ".profile-paper,.profile-document,.amber-main,.mh,.mh-guide,.mh-slot";
    const candidates = [
      document.documentElement,
      document.body,
      ...document.querySelectorAll(zones),
    ];
    return {
      width: innerWidth,
      height: innerHeight,
      overflow: candidates.filter(nonempty).map((element) => element.className || element.tagName),
    };
  });
  assert.deepEqual(layout, { ...page.viewportSize(), overflow: [] }, "检查屏宽或横向溢出");
}

export async function shot(page, folder, name) {
  assert(/^[a-z0-9-]+$/.test(name));
  await ready(page);
  await checkLayout(page);
  const { width, height } = page.viewportSize();
  const png = await page.screenshot({ animations: "disabled", timeout: 30000 });
  assert.equal(png.readUInt32BE(16), width);
  assert.equal(png.readUInt32BE(20), height);
  const file = name + "-" + width + ".png";
  await writeFile(join(folder, file), png);
  return file;
}

function move(node, top) {
  let area = node;
  while (area && area !== document.body) {
    const scrollable = /^(auto|scroll)$/.test(getComputedStyle(area).overflowY);
    if (scrollable && area.scrollHeight > area.clientHeight + 1) break;
    area = area.parentElement;
  }
  if (!area || area === document.body) area = document.scrollingElement;
  area.scrollTo({ top, behavior: "instant" });
  const max = area.scrollHeight - area.clientHeight;
  return { top: area.scrollTop, max, step: Math.floor(area.clientHeight * 0.8) };
}

// 有些页面将内容放进固定高度的工作台，fullPage 截图只能得到首屏。逐屏真实滚动，原样保留工具栏。
export async function sequence(page, folder, name, selector) {
  const target = page.locator(selector).first();
  await target.waitFor();
  await ready(page);
  const files = [];
  let scroll = await target.evaluate(move, 0);
  while (true) {
    const suffix = files.length ? "-part" + (files.length + 1) : "";
    files.push(await shot(page, folder, name + suffix));
    if (scroll.top >= scroll.max - 1) break;
    assert(files.length < 40, "请核对滚动区域是否异常增长");
    const next = await target.evaluate(move, scroll.top + scroll.step);
    assert(next.top > scroll.top, "长内容没有向下滚动");
    scroll = next;
  }
  await target.evaluate(move, 0);
  return files;
}

export async function withReview(browser, viewport, test, signed, run) {
  const start = test.requests.length;
  const { page, errors } = await reviewPage(browser, viewport, {
    when: test.event.home.as_of,
    signed,
  });
  try {
    const result = await run(page);
    const calls = test.requests.slice(start);
    assert(calls.length > 0, "未访问本机示例接口，请检查 API_ORIGIN 和页面端口");
    assert.deepEqual(
      calls.filter((row) => row.status >= 400),
      [],
      "存在未登记的本机接口",
    );
    if (!signed)
      assert(
        calls.every((row) => !row.signed),
        "访客请求不能带本人身份",
      );
    assert.deepEqual(errors, []);
    return result;
  } catch (failure) {
    console.error("本机页面检查未通过", viewport.width, new URL(page.url()).pathname, errors);
    console.error(test.requests.slice(start).filter((row) => row.status >= 400));
    throw failure;
  } finally {
    await page.close();
  }
}
