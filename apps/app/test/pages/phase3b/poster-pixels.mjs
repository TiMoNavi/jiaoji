// 在仓库根目录运行 node apps/app/test/pages/phase3b/poster-pixels.mjs
// 需已安装项目依赖并生成扩展目录、本机 Chrome 和包含 00331532 的 Git 历史。
// 只比较下载原图，背景读取使用本地虚构配图。无需服务、账号或任何输入文件。
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createBackground, samples } from "./poster-samples.mjs";
import { baseline, posterSources } from "./poster-source.mjs";

function installPixelReader() {
  window.readPoster = async (source, topColor) => {
    if (!source.startsWith("data:image/png;base64,")) throw Error("导出结果缺少 PNG");
    const image = new Image();
    image.src = source;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    if (width !== 1080 || height !== 1920) throw Error(`导出尺寸异常，得到 ${width}×${height}`);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, width, height);
    // 票面顶部正中没有文字和遮罩。两版都没画出背景时，单纯比差也会通过。
    const offset = (16 * width + width / 2) * 4;
    if (topColor?.some((channel, i) => channel !== data[offset + i]))
      throw Error("导出的海报没有正确显示配图");
    // 同一浏览器内每四个字节就是一个 RGBA 像素，任意通道不同都算差异。
    const pixels = new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4);
    if (!pixels.some((pixel) => pixel !== pixels[0])) throw Error("海报成了单色空图");
    return pixels;
  };
}

async function compare({ original, current, preview, asset }) {
  async function render(markup, convert) {
    const template = document.createElement("template");
    template.innerHTML = markup;
    const svg = template.content.querySelector("svg");
    const background = svg.querySelector("image");
    if (background?.getAttribute("href") !== preview) throw Error("海报背景与样例不符");
    // 挂载前改用同页的本地预览地址，让两份下载代码都经正式客户端读取同一份配图。
    if (background) background.setAttribute("href", asset.url);
    document.body.replaceChildren(svg);
    await document.fonts.ready;
    return window.readPoster(await convert(svg), asset?.topColor);
  }
  let before, after;
  try {
    before = await render(original, window.exportOriginal);
    after = await render(current, window.exportCurrent);
  } finally {
    if (asset) URL.revokeObjectURL(asset.url);
  }
  let different = 0;
  let first;
  for (let index = 0; index < before.length; index++) {
    if (before[index] === after[index]) continue;
    different++;
    first ??= [index % 1080, Math.floor(index / 1080)];
  }
  return { different, first, total: before.length };
}

async function offlinePage(browser, exporters) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    timezoneId: "Asia/Shanghai",
    locale: "zh-CN",
    reducedMotion: "reduce",
    offline: true,
    serviceWorkers: "block",
    acceptDownloads: false,
  });
  await page.route(/^https?:/, (route) => route.abort());
  await page.setContent(`<meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; img-src data: blob:; connect-src blob:; script-src 'unsafe-inline'">`);
  await page.evaluate(installPixelReader);
  await page.addScriptTag({ content: exporters });
  return page;
}

function markup(Poster, input) {
  const svg = renderToStaticMarkup(createElement(Poster, structuredClone(input)));
  assert(svg.startsWith("<svg"), "活动海报没有生成 SVG");
  return svg;
}

test("活动海报导出原图与停点 3 逐像素一致", { timeout: 60000 }, async (suite) => {
  assert.equal(samples.length, 3);
  assert.equal(samples.filter((input) => input.preview).length, 1);
  const sources = await posterSources();
  const browser = await chromium.launch({
    channel: "chrome",
    args: ["--disable-gpu", "--disable-accelerated-2d-canvas", "--font-render-hinting=none"],
  });
  suite.after(() => browser.close());
  suite.diagnostic(`旧版 ${baseline}，Chrome ${browser.version()}`);
  const page = await offlinePage(browser, sources.exporters);
  for (const input of samples) {
    await suite.test(input.info.title, async (sample) => {
      const result = await page.evaluate(compare, {
        original: markup(sources.original, input),
        current: markup(sources.current, input),
        preview: input.preview,
        asset: input.preview ? await page.evaluate(createBackground) : undefined,
      });
      sample.diagnostic(`1080×1920，共 ${result.total} 个像素，差异 ${result.different} 个`);
      assert.equal(result.total, 1080 * 1920);
      assert.equal(result.different, 0, `首个不同像素的坐标为 (${result.first})`);
    });
  }
});
