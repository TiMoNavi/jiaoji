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

async function expired({ page, faults, calls }) {
  faults.add("/auth/registration");
  await page.goto(origin + "/register");
  await expectText(page, "登录已经过期了");
  assert(!calls.some((c) => c.key === "/auth/register"));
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
  await click(page, "立即报名");
  await click(page, "确认报名");
  await expectText(page, "模拟服务繁忙");
  faults.delete(key);
  await click(page, "确认报名");
  await expectText(page, "申请已提交");
  assert.equal(calls.filter((c) => c.key === key).length, 2);
}

async function hidePerson({ page, data, calls }) {
  data["/contacts/inbox"] = { ...data["/contacts/inbox"], contacts: [] };
  await page.goto(origin + "/inbox");
  const reply = page.waitForResponse((r) => r.url().endsWith(`/contacts/requests/${requestId}`));
  await click(page, "先不认识");
  await reply;
  const patch = calls.find((c) => c.key === `/contacts/requests/${requestId}`);
  assert.equal(patch.verb, "PATCH");
  assert.equal(JSON.parse(patch.body).decision, "ignored");
}

async function landing(test, setting, expected) {
  const { page, data } = test;
  const participant = data["/events"].joined[0];
  if (setting === "first") data["/events"] = { joined: [], organized: [] };
  if (setting === "published") data["/me"] = { ...data["/me"], profile_published_at: date };
  if (setting === "waiting")
    data["/events"] = { joined: [{ ...participant, state: "pending" }], organized: [] };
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
  guestRetry,
  chatRetry,
  joinRetry,
  hidePerson,
  (t) => landing(t, "first", "/start"),
  (t) => landing(t, "published", "/e/MAP234"),
  (t) => landing(t, "waiting", "/events"),
  (t) => landing(t, "organizer", `/organizer/${eventId}`),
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
