import { eventId, requestId } from "./fixtures.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { setup, finish, mockBackend, origin } from "./backend.mjs";
import { date } from "./fixtures.mjs";

const expectText = async (page, phrase) =>
  page.waitForFunction((text) => document.body.innerText.includes(text), phrase);
const click = async (page, name) => page.getByRole("button", { name, exact: true }).first().click();

async function missingInvite({ page }) {
  await page.goto(origin + "/e/MISSING");
  await expectText(page, "没有找到这场活动");
  await page.getByText("去我的活动").click();
  await page.waitForURL("**/events");
}

async function missingCode({ page, calls }) {
  await page.goto(origin + `/checkin?event=${eventId}`);
  await expectText(page, "链接不完整");
  assert(!calls.some((c) => c.key.endsWith("/actions")));
}

async function expired({ page, calls }) {
  await page.route(origin + "/api/auth/registration", (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: "unauthorized", message: "注册已过期，请重新登录" } },
    }),
  );
  await page.goto(origin + "/register");
  await expectText(page, "登录已经过期了");
  assert(!calls.some((c) => c.key === "/auth/register"));
}

async function registrationRetry({ page, faults, calls }) {
  faults.add("/auth/registration");
  await page.goto(origin + "/register");
  await expectText(page, "模拟服务繁忙");
  assert.equal(await page.getByText("登录已经过期了").count(), 0);
  faults.delete("/auth/registration");
  await click(page, "重试");
  await page.getByPlaceholder("名字或昵称").fill("小满");
  assert(!calls.some((c) => c.key === "/auth/register" || c.key === "/auth/login"));
}

function waiting(data) {
  const event = data["/events"].joined[0];
  data["/events"] = { joined: [{ ...event, state: "pending" }], organized: [] };
  data["/events/" + event.id + "/notifications"] = {
    unread_count: 0,
    items: [],
    next_cursor: null,
  };
}

async function eventsRetry({ page, faults, data, calls }) {
  waiting(data);
  faults.add("/events");
  await page.goto(origin + "/events");
  const main = page.locator(".mv");
  await main.getByText(/模拟服务繁忙/).waitFor();
  faults.delete("/events");
  await main.getByRole("button", { name: "重试", exact: true }).click();
  const card = main.locator("a.mv-poster").filter({ hasText: "待审核" });
  await card.getByText("查看进度").waitFor();
  assert.equal(await card.getByText("进入活动").count(), 0);
  const input = main.getByLabel("邀请码", { exact: true });
  await input.fill("O12345");
  assert(await main.getByRole("button", { name: "查看", exact: true }).isDisabled());
  assert(!calls.some((c) => c.key.endsWith("/join")));
}

async function sidebarInvite({ page, data, calls }) {
  data["/events"] = { joined: [], organized: [] };
  await page.goto(origin + "/events");
  const side = page.locator(".tp-side-join");
  await side.waitFor({ state: "attached" });
  if (await page.locator(".ui-as-side[inert]").count()) await click(page, "Open sidebar");
  const input = side.getByLabel("活动邀请码");
  const review = side.getByRole("button", { name: "查看" });
  await input.fill("O12345");
  assert(await review.isDisabled());
  await input.fill("map234");
  const destination = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return request.isNavigationRequest() && url.origin === origin && url.pathname === "/e/MAP234";
  });
  await review.click();
  assert.equal(new URL((await destination).url()).search, "?join=1");
  assert(!calls.some((call) => call.verb === "POST" && call.key.endsWith("/join")));
}

async function guestRetry({ page, faults, calls }) {
  const key = "/profiles/shiori/page";
  faults.add(key);
  await page.goto(origin + "/p/shiori");
  await expectText(page, "模拟服务繁忙");
  const count = calls.filter((c) => c.key === key).length;
  faults.delete(key);
  await click(page, "重试");
  await expectText(page, "用地图记录街巷");
  assert(calls.filter((c) => c.key === key).length > count);
}

async function chatRetry(test) {
  const { page } = test;
  test.failTurn = true;
  await page.goto(origin + "/chat");
  const ask = page.getByRole("button", { name: "让小云来访谈", exact: true });
  await ask.waitFor();
  assert(!test.calls.some((row) => row.key.endsWith("/turns")));
  await ask.click();
  await expectText(page, "模拟服务繁忙");
  test.failTurn = false;
  await page.getByLabel("输入框", { exact: true }).first().fill("请换一个问题");
  await click(page, "发送");
  await expectText(page, "先聊聊你做过的地图");
}

async function joinRetry({ page, faults, calls }) {
  const key = "/invites/MAP234/join";
  faults.add(key);
  await page.goto(origin + "/e/MAP234");
  await click(page, "申请参加");
  await click(page.getByRole("dialog", { name: "报名参加" }), "申请参加");
  await expectText(page, "模拟服务繁忙");
  faults.delete(key);
  await click(page.getByRole("dialog", { name: "报名参加" }), "申请参加");
  await expectText(page, "申请已提交");
  assert.equal(calls.filter((c) => c.key === key).length, 2);
}

async function deferIntroduction({ page, data, calls }) {
  data[`/contacts/requests/${requestId}`] = { id: requestId, status: "pending" };
  data["/contacts/inbox"] = { ...data["/contacts/inbox"], contacts: [] };
  await page.goto(origin + "/inbox");
  const reply = page.waitForResponse((r) => r.url().endsWith(`/contacts/requests/${requestId}`));
  await click(page, "先放着");
  await reply;
  const patch = calls.find((c) => c.key === `/contacts/requests/${requestId}`);
  assert.equal(patch.verb, "PATCH");
  assert.deepEqual(JSON.parse(patch.body), { action: "defer" });
  await expectText(page, "已先放着。TA 不会收到提醒，你可以稍后再决定。");
  await page.locator(".mail-card").getByText("已暂放，TA 不会收到提醒").waitFor();
  assert.equal(await page.getByRole("button", { name: "先放着" }).count(), 0);
}

async function landing(test, setting, expected) {
  const { page, data } = test;
  const participant = data["/events"].joined[0];
  if (setting === "first") data["/events"] = { joined: [], organized: [] };
  if (setting === "published") data["/me"] = { ...data["/me"], profile_published_at: date };
  if (setting === "waiting") waiting(data);
  if (setting === "organizer") {
    data["/events"] = { joined: [], organized: [{ ...participant, role: "organizer" }] };
    data["/me"] = { ...data["/me"], profile_published_at: date };
  }
  await page.goto(origin + "/go");
  await page.waitForURL(origin + expected);
}

const checks = [
  missingInvite,
  missingCode,
  expired,
  registrationRetry,
  eventsRetry,
  sidebarInvite,
  guestRetry,
  chatRetry,
  joinRetry,
  deferIntroduction,
  (t) => landing(t, "first", "/events"),
  (t) => landing(t, "published", "/events"),
  (t) => landing(t, "waiting", "/events"),
  (t) => landing(t, "organizer", "/events"),
];

async function run(browser, viewport) {
  for (const [index, check] of checks.entries()) {
    const test = await setup(browser, viewport);
    try {
      await check(test);
      await finish(test);
      console.info("ok", viewport.width, index, check.name);
    } catch (e) {
      console.error(
        viewport.width,
        index,
        check.name,
        e.message.slice(0, 250),
        test.errors.slice(0, 2),
      );
      process.exitCode = 1;
      await test.page.close();
    }
  }
}

const server = await mockBackend();
try {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
    headless: true,
  });
  try {
    await Promise.all([
      run(browser, { width: 390, height: 844 }),
      run(browser, { width: 1440, height: 900 }),
    ]);
  } finally {
    await browser.close();
  }
} finally {
  server.close();
}
