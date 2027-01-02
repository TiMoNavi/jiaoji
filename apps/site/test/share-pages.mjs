// 使用本机统一入口。应用提供现有默认头像，公开站提供正文，虚构接口只监听回环地址。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { handle, icon, mask, media, sample, startMock } from "./share-fixtures.mjs";

const port = Number(process.env.PAGE_TEST_API_PORT ?? 14771);
const appPort = Number(process.env.PAGE_TEST_PORT ?? 14772);
for (const value of [port, appPort]) assert(Number.isInteger(value) && value > 0 && value <= 65535);
assert.notEqual(port, appPort);
const origin = "http://127.0.0.1:" + appPort;
const url = origin + "/p/" + handle;
const release = process.argv.includes("--in-memory")
  ? await (await import("./release-transport.mjs")).release(origin, port)
  : undefined;
const request = release?.request ?? fetch;

async function firstResponse(state) {
  state.calls = [];
  const response = await request(url, {
    headers: { "User-Agent": "Twitterbot/1.0", cookie: "fictional=1" },
  });
  assert(response.ok);
  const body = await response.text();
  const head = body.split("</head>")[0];
  assert(!body.includes(mask) && !body.includes("账号原昵称"));
  assert(state.calls.length > 0);
  assert(
    state.calls.every((call) => !call.signed && call.path === "/api/profiles/" + handle + "/page"),
  );
  assert.equal(state.calls.length, 1);
  assert(response.headers.get("cache-control")?.includes("no-store"));
  if (state.blocked) {
    assert(!body.includes(state.profile.owner.displayName) && !head.includes("og:image"));
    assert(!body.includes(media));
    return;
  }
  const name = state.profile.owner.displayName;
  const headline = state.profile.facts[0].data.headline;
  assert(head.includes('property="og:title" content="' + name + '"'));
  assert(head.includes('property="og:description" content="' + headline + '"'));
  const image = origin + (state.profile.owner.avatar?.src ?? icon);
  assert(head.includes('property="og:image" content="' + image + '"'));
  const imageResponse = await request(image);
  assert(imageResponse.ok && imageResponse.headers.get("content-type")?.startsWith("image/"));
  if (image.endsWith(media))
    assert(imageResponse.headers.get("cache-control")?.includes("no-store"));
  assert(body.slice(head.length).includes(headline));
}

async function ordinaryRequest(state) {
  const response = await request(url, { headers: { "User-Agent": "JiaojiPreviewTest/1.0" } });
  const html = await response.text();
  assert(response.ok && response.headers.get("cache-control")?.includes("no-store"));
  assert(!html.includes(mask) && !html.includes("账号原昵称"));
  assert(!html.includes("/api/me/"));
  if (state.blocked) {
    assert(!html.includes(state.profile.owner.displayName));
    assert(!html.includes('property="og:image"'));
  } else {
    assert(html.includes('property="og:title" content="' + state.profile.owner.displayName + '"'));
    assert(
      html.includes(
        'property="og:description" content="' + state.profile.facts[0].data.headline + '"',
      ),
    );
    assert(
      html.includes(
        'property="og:image" content="' + origin + (state.profile.owner.avatar?.src ?? icon) + '"',
      ),
    );
  }
}

async function checkPage(page, state, kind) {
  state.blocked = false;
  state.profile = sample(kind);
  console.info("核对公开页", page.viewportSize().width, kind);
  await firstResponse(state);
  if (kind === "rich") await ordinaryRequest(state);
  await page.goto(url);
  await page.getByRole("button", { name: "复制链接" }).waitFor();
  const paper = page.locator(".profile-document");
  await paper.getByText(state.profile.facts[0].data.headline, { exact: false }).first().waitFor();
  assert.equal(
    await page.locator(".paper-toolbar strong").textContent(),
    state.profile.owner.displayName,
  );
  const text = await page.locator("main").innerText();
  assert(!text.includes(mask) && !text.includes("账号原昵称"));
  assert(!state.calls.some((call) => call.path === "/api/profiles/" + handle));
  if (kind !== "simple") assert(text.includes("河边的桥") && text.includes("绘制结构图"));
  if (kind !== "rich")
    assert(
      !state.calls.some((call) => call.path.includes("/media/") || call.path.includes("/avatars/")),
    );
}

async function updated(page, state) {
  state.profile = sample("rich", 2);
  await firstResponse(state);
  await page.reload();
  await page.getByRole("button", { name: "复制链接" }).waitFor();
  await page.getByText("把纸桥施工过程画出来2", { exact: false }).first().waitFor();
  assert(!(await page.locator("main").innerText()).includes("纸桥绘图员1"));
  state.blocked = true;
  await firstResponse(state);
  await ordinaryRequest(state);
  await page.reload();
  await page.getByText("暂时没有可查看的画像").waitFor();
  assert(!(await page.locator("main").innerText()).includes("纸桥绘图员"));
  assert.equal((await request(origin + media)).status, 404);
}

async function verifyBrowser(browser, state, viewport) {
  const page = await browser.newPage({ viewport, locale: "zh-CN", serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", () => errors.push("页面异常"));
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin !== origin
      ? route.abort()
      : release
        ? release.route(route)
        : route.continue(),
  );
  page.setDefaultTimeout(12000);
  try {
    for (const kind of ["simple", "long", "no-photo", "rich"]) await checkPage(page, state, kind);
    await updated(page, state);
    assert.deepEqual(errors, []);
    console.info(viewport.width, "首次响应、公开阅读、图片授权、发布更新、关闭后重读通过");
  } finally {
    await page.close();
  }
}
let mock;
process.exitCode = 1;
try {
  mock = await startMock(port);
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
    headless: true,
  });
  try {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ])
      await verifyBrowser(browser, mock.state, viewport);
    process.exitCode = 0;
  } finally {
    await browser.close();
  }
} catch (error) {
  console.error("分享检查失败", error.name, error.message.split("\n")[0].slice(0, 120));
  throw error;
} finally {
  mock?.close();
  await release?.close();
}
