// 按 README 启动本机页面，再串行运行登录回跳和名单试走。
import { closeSubmitted } from "./invitation-progress.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { once } from "node:events";
import { setup, origin, finish } from "./backend.mjs";
import { configureMember, entered, outside } from "./member-home.mjs";
import {
  attachSample,
  inviteApi,
  invitation,
  join,
  overview,
  prefill,
  roster,
  standing,
} from "./enrollment-backend.mjs";
import { organizers } from "./enrollment-organizer.mjs";
import { invite } from "./fixtures.mjs";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const dialog = (page) => page.getByRole("dialog", { name: "名单核验" });
const count = (fixture, req) => fixture.sent.filter((entry) => entry.req === req).length;
const go = (page, suffix = "") => page.goto(origin + invitation + suffix);

async function prefillOnly({ page, sample }) {
  sample.invite = { ...invite, join_policy: "approval" };
  sample.overview = overview(false);
  sample.rosterState = "not_found";
  await go(page);
  await button(page, "核对名单").click();
  const form = dialog(page);
  await form.getByText(/只.*填资料/).waitFor();
  await form.getByPlaceholder("学号").fill("RQ07");
  await form.getByPlaceholder("核验码").fill("NOPE");
  await button(form, "核验").click();
  await form.getByText(/没有核对上/).waitFor();
  assert.doesNotMatch(await form.innerText(), /芦青|画河道图/);
  sample.rosterState = "claimed";
  await form.getByPlaceholder("核验码").fill("RV2375");
  await button(form, "核验").click();
  await form.getByText(/已核对.*还没报名/).waitFor();
  assert.equal(await form.getByLabel("姓名").inputValue(), prefill.name);
  await form.getByLabel("简介").fill("手绘河道图");
  const save = "PUT " + roster + "/mine";
  sample.fail.add(save);
  await button(form, "保存为草稿").click();
  await form.getByRole("alert").waitFor();
  sample.fail.clear();
  await button(form, "保存为草稿").click();
  await form.getByText(/已保存/).waitFor();
  assert.doesNotMatch(await form.innerText(), /已入场/);
  assert.equal(sample.sent.findLast((entry) => entry.req === save).body.material, "手绘河道图");
  await button(form, "关闭").click();
  assert(await button(page, "申请参加").isEnabled());
  assert.equal(count(sample, "POST " + join), 0);
}

async function approval(test) {
  const { page, sample } = test;
  const req = "POST " + join;
  sample.fail.add(req);
  await button(page, "申请参加").click();
  await button(page.getByRole("dialog", { name: "报名参加" }), "申请参加").click();
  await page
    .getByRole("alert")
    .filter({ hasText: /示例保存失败/ })
    .waitFor();
  sample.fail.clear();
  await button(page.getByRole("dialog", { name: "报名参加" }), "申请参加").click();
  await page.getByText("申请已提交", { exact: true }).waitFor();
  await closeSubmitted(page);
  await outside(test, test.participationStart);
  sample.invite.viewer = standing("active");
  await button(page, "待审核 · 查看申请").click();
  await button(page.getByRole("dialog", { name: "报名进度" }), "刷新进度").click();
  await entered(test);
  assert.equal(page.url(), origin + invitation);
  assert.equal(count(sample, req), 2);
}

async function admitted(test) {
  const { page, sample } = test;
  sample.overview = overview(true);
  sample.invite = { ...invite, join_policy: "roster", full: true, registration: "paused" };
  sample.admitted = true;
  sample.fail.add("GET /roster/lookup");
  await go(page);
  await button(page, "重试名单核验").waitFor();
  sample.fail.clear();
  await button(page, "重试名单核验").click();
  await button(page, "核对名单并报名").click();
  const form = dialog(page);
  assert.match(await form.innerText(), /直接入场/);
  await form.getByPlaceholder("学号").fill("RQ07");
  await form.getByPlaceholder("核验码").fill("RV2375");
  await button(form, "核验").click();
  await form.getByText(/已入场/).waitFor();
  await button(form, "关闭").click();
  await entered(test);
  assert.equal(page.url(), origin + invitation);
  assert.equal(count(sample, "POST " + join), 2);
}

async function direct(test) {
  const { page, sample } = test;
  sample.invite = { ...invite, join_policy: "open", viewer: standing("left") };
  sample.overview = overview(true, [], []);
  await go(page, "?join=1");
  await button(page.getByRole("dialog", { name: "报名参加" }), "报名").click();
  await entered(test);
  assert.equal(page.url(), origin + invitation);
  assert.equal(count(sample, "POST " + join), 3);
}

async function closed({ page, sample }) {
  sample.invite = { ...invite, join_policy: "roster", viewer: standing("removed") };
  sample.overview = overview(true);
  await go(page, "?join=1");
  await button(page, "无法报名").waitFor();
  assert.equal(await page.getByRole("button", { name: /^核对名单(?:并报名)?$/ }).count(), 0);
  assert.equal(await page.getByRole("dialog").count(), 0);
  sample.invite = { ...invite, info: { ...invite.info, ends_at: "2020-01-01T00:00:00Z" } };
  await go(page);
  assert(await button(page, "活动已结束").isDisabled());
  assert.equal(await page.getByRole("button", { name: /^核对名单(?:并报名)?$/ }).count(), 0);
  assert.equal(count(sample, "POST " + join), 3);
}

async function personalLink({ page, sample }) {
  const token = "RQ07-sample_abcdef234567";
  sample.invite = { ...invite, join_policy: "roster", viewer: null, registration: "closed" };
  await page.route(origin + "/start?**", (route) =>
    route.fulfill({ contentType: "text/html", body: "登录" }),
  );
  await go(page, "?roster=" + token + "&return_to=other&extra=123");
  await button(page, "核对名单并报名").click();
  await page.waitForURL(origin + "/start?code=" + invite.code + "&roster=" + token);
  sample.invite.viewer = invite.viewer;
  sample.overview = overview(true, undefined, ["link"]);
  sample.admitted = false;
  await go(page, "?roster=" + token);
  const form = dialog(page);
  await button(form, "核验").click();
  await form.getByText(/已核对/).waitFor();
  assert.doesNotMatch(await form.innerText(), /已入场/);
  assert.deepEqual(sample.sent.findLast((entry) => entry.req === "POST /roster/claim").body, {
    invite_code: invite.code,
    method: "link",
    secret: token,
  });
  assert.equal(page.url(), origin + invitation);
  await button(form, "关闭").click();
  assert.equal(await page.getByRole("button", { name: /^(报名|申请参加)$/ }).count(), 0);
}

async function limits({ page, sample }) {
  sample.overview = overview();
  const cases = [
    [{ full: true, info: { ...invite.info, waitlist_enabled: false } }, "名额已满"],
    [{ registration: "paused" }, "报名暂停中"],
    [{ registration: "closed" }, "报名已截止"],
  ];
  for (const [limits, label] of cases) {
    sample.invite = { ...invite, ...limits };
    await go(page, "?join=1");
    await button(page, "核对名单").waitFor();
    assert(await button(page, label).isDisabled());
    assert.equal(await page.getByRole("dialog").count(), 0);
  }
  assert.equal(count(sample, "POST " + join), 3);
}

async function review({ page, sample }) {
  sample.invite = { ...invite, join_policy: "roster" };
  sample.overview = overview(true, undefined, ["student"]);
  sample.rosterState = "awaiting";
  await go(page, "?join=1");
  const form = dialog(page);
  await form.getByText(/人工核对/).waitFor();
  await form.getByPlaceholder("学号").fill("RQ07");
  await button(form, "核验").click();
  await form.getByText(/等待主办方核对/).waitFor();
  assert.doesNotMatch(await form.innerText(), /已入场|芦青/);
  await button(form, "关闭").click();
  await button(page, "核对名单并报名").click();
  await form.getByPlaceholder("学号").waitFor();
  await button(form, "关闭").click();
  assert.equal(count(sample, "POST " + join), 3);
}

const participants = [
  prefillOnly,
  approval,
  admitted,
  direct,
  closed,
  personalLink,
  limits,
  review,
];
async function run(browser, width) {
  const test = await setup(browser, { width, height: width === 390 ? 844 : 900 });
  test.sample = await attachSample(test.page);
  const api = await inviteApi(test.sample);
  try {
    for (const check of [...organizers, ...participants]) {
      if (check === prefillOnly) {
        test.participationStart = test.calls.length;
        await configureMember(test, () => test.sample.invite.viewer?.state === "active");
      }
      const since = test.calls.length;
      await check(test);
      if (participants.includes(check) && test.sample.invite.viewer?.state !== "active")
        await outside(test, since);
      assert(
        await test.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      );
      console.info("ok", width, check.name);
    }
  } finally {
    api.close();
    await once(api, "close");
    await finish(test);
  }
}

assert(["http://127.0.0.1:14772", "http://127.0.0.1:16773"].includes(origin));
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  headless: true,
});
try {
  for (const width of [390, 1440]) await run(browser, width);
} finally {
  await browser.close();
}
