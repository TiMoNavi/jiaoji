import { chromium } from "playwright";
import assert from "node:assert/strict";
import { eventId } from "./fixtures.mjs";
import { setup, origin, mockBackend, finish } from "./backend.mjs";
import { checkinDetails, configureMember, entered, outside } from "./member-home.mjs";

const target = origin + "/e/MAP234";
function scriptReport(page) {
  const inspected = [];
  page.on("response", (response) => {
    if (response.request().resourceType() !== "script" || !response.ok()) return;
    inspected.push(
      response
        .text()
        .then((text) => ({
          workspace: text.includes("ui-as-side__history-row"),
          member: text.includes("mh-guide"),
        }))
        .catch(() => ({})),
    );
  });
  return async () => {
    const scripts = await Promise.all(inspected.splice(0));
    return {
      workspace: scripts.some((item) => item.workspace),
      member: scripts.some((item) => item.member),
    };
  };
}

async function identify(test, state) {
  test.admitted = state === "active";
  const context = test.page.context();
  await context.clearCookies();
  if (state)
    await context.addCookies([{ name: "jiaoji_session", value: "example-" + state, url: origin }]);
}

async function visitor(test, loaded, state = null) {
  await identify(test, state);
  const start = test.calls.length;
  const { page } = test;
  await page.goto(target);
  await page.getByRole("tablist", { name: "活动内容" }).waitFor();
  const action = state === "pending" ? "待审核 · 查看申请" : "申请参加";
  await page.getByRole("button", { name: action, exact: true }).click({ trial: true });
  await page.getByRole("tab", { name: /成员/ }).click();
  await page.getByText("名单仅限已入场成员查看").waitFor();
  await outside(test, start);
  assert(!test.calls.slice(start).some((item) => item.key.endsWith("/people")));
  assert.deepEqual(
    await loaded(),
    { workspace: false, member: false },
    "场外不应下载工作台或成员主页",
  );
}

async function member(test, loaded) {
  await identify(test, "active");
  const { page } = test;
  await page.goto(target);
  const main = await entered(test);
  assert((await loaded()).member, "已入场后没有加载成员主页");
  await checkinDetails(test);
  await main.locator(".mh-tabs").getByRole("link", { name: "我的", exact: true }).click();
  await page.waitForURL(
    (url) =>
      url.origin === origin && url.pathname === "/me" && url.searchParams.get("event") === eventId,
  );
  await page.getByText("主页未发布", { exact: false }).first().waitFor();
  await page.locator(".ui-as-app").first().waitFor();
  assert((await loaded()).workspace, "个人主页没有加载工作台");
}

async function exercise(browser, width) {
  const test = await setup(browser, { width, height: width === 390 ? 844 : 900 });
  try {
    await configureMember(test, () => test.admitted);
    const loaded = scriptReport(test.page);
    await visitor(test, loaded);
    await visitor(test, loaded, "pending");
    await member(test, loaded);
    await visitor(test, loaded);
    console.info("ok", width, "访客、待审、成员签到、个人主页与退出");
  } finally {
    await finish(test);
  }
}

const mock = await mockBackend({ anonymous: true });
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
try {
  for (const width of [390, 1440]) await exercise(browser, width);
} finally {
  await browser.close();
  mock.close();
}
