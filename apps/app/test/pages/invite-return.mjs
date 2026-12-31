/** 启动与页面回归同一套本机双站；API_ORIGIN 指向本脚本的虚构邀请接口。 */
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { setup, origin, finish, delayScripts } from "./backend.mjs";
import { date } from "./fixtures.mjs";
import { checkRegistrationBack, contactFixture, fillRegistrationContact } from "./registration.mjs";
import { cases } from "./actions.mjs";
import {
  checkinDetails,
  configureMember,
  dashboard,
  entered,
  outside,
  revisitCheckin,
} from "./member-home.mjs";
import {
  peoplePath,
  internalName,
  publicName,
  people,
  returnCookie,
  setViewer,
  startServer,
} from "./invite-return-backend.mjs";

const target = "/e/MAP234";
const joinTarget = target + "?join=1";
const roster = "example_roster-link";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const screens = [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
];

async function routeLogin(test, firstLogin) {
  const { page, data } = test;
  let anonymous = true;
  await page.route(origin + "/api/account/me", (route) =>
    anonymous
      ? route.fulfill({ status: 401, json: { error: { code: "unauthorized", message: "请登录" } } })
      : route.fallback(),
  );
  await page.route(origin + "/api/auth/login?*", (route) => {
    const url = new URL(route.request().url());
    const path = url.searchParams.get("return_to");
    test.logins.push(path);
    data["/auth/registration"] = { ...data["/auth/registration"], return_to: path };
    anonymous = false;
    return route.fulfill({ status: 303, headers: { location: firstLogin ? "/register" : path } });
  });
}

async function submitted(test) {
  const { page } = test;
  const name = page.getByPlaceholder("名字或昵称");
  await name.fill("林禾");
  await button(page, "下一步").click();
  await fillRegistrationContact(page);
  await button(page, "完成注册").waitFor();
  assert.equal(await page.getByLabel("活动邀请码").count(), 0);
  assert(await button(page, "完成注册").isDisabled());
  await checkRegistrationBack(page);
  const agreements = page.locator('input[type="checkbox"]');
  for (let index = 0; index < 2; index++) await agreements.nth(index).check({ force: true });
  await button(page, "完成注册").click();
}

async function returned(test, expected) {
  const { page, requested, calls } = test;
  await page.waitForURL((url) => url.pathname === target);
  if (test.fixture.state === "active") {
    await entered(test);
    await page.waitForFunction(() => !new URL(location.href).searchParams.has("join"));
  } else {
    await page.getByText("河岸创作夜", { exact: false }).first().waitFor();
    await outside(test, test.visitStart);
  }
  assert(requested.includes(expected), "应回到原场并保留报名意图");
  assert(!requested.includes("/chat"), "不能转向画像访谈");
  assert(!calls.some(({ key }) => key === "/me/onboarding" || key.endsWith("/join")));
}

async function newAccount(test) {
  setViewer(test, null);
  await routeLogin(test, true);
  await test.page.goto(origin + "/start?code=MAP234");
  await submitted(test);
  await returned(test, joinTarget);
  assert.deepEqual(test.logins, [joinTarget]);
  const writes = test.calls.filter(({ key }) => key === "/auth/register");
  assert.equal(writes.length, 1);
  assert.deepEqual(JSON.parse(writes[0].body), {
    display_name: "林禾",
    terms_version: "t1",
    privacy_version: "p1",
  });
}

async function rosterRegistration(test) {
  setViewer(test, null);
  await routeLogin(test, true);
  await test.page.goto(origin + "/start?code=MAP234&roster=" + roster + "&extra=no");
  await submitted(test);
  const expected = target + "?roster=" + roster;
  await returned(test, expected);
  assert.deepEqual(test.logins, [expected]);
  assert(!test.calls.some(({ key, body }) => key === "/auth/register" && body.includes(roster)));
}

async function existingMember(test) {
  setViewer(test, "active");
  await routeLogin(test, false);
  await test.page.goto(origin + "/start?code=MAP234");
  await returned(test, joinTarget);
  assert.deepEqual(test.logins, [joinTarget]);
  await memberAccess(test);
}

async function openPeople({ page, fixture }) {
  // 标题随服务端首屏就绪，须等登录意图在浏览器消费，再实际切换一次标签。
  await page.waitForFunction(() => !new URL(location.href).searchParams.has("join"));
  if (fixture.state === null || fixture.state === "left") {
    const invitation = page.getByRole("dialog", { name: "报名参加" });
    await button(invitation, "申请参加").waitFor();
    await page.keyboard.press("Escape");
    await invitation.waitFor({ state: "hidden" });
  }
  if (fixture.state === "active") await button(dashboard(page), "参加者").click();
  else await page.getByRole("tab", { name: /成员/ }).click();
  const panel = page.locator(".ev-people");
  await panel.waitFor();
  return panel;
}

function accessed(test, since = 0) {
  return test.calls
    .slice(since)
    .map(({ key }) => key)
    .filter((key) => key.endsWith("/activities") || key.endsWith("/people"));
}

async function restricted(test, since = 0) {
  const panel = await openPeople(test);
  await panel.locator(".ev-people-head p").filter({ hasNotText: "正在看看都有谁" }).waitFor();
  assert.deepEqual(accessed(test, since), [], "未入场不得请求本场内部名单或现场数据");
  assert(!(await panel.textContent()).includes(internalName));
  assert(!(await panel.textContent()).includes(publicName));
  await outside(test, since);
}

async function memberAccess(test) {
  assert.deepEqual(accessed(test), [], "打开成员页前不应加载内部名单或签到明细");
  const panel = await openPeople(test);
  await button(panel, "名单").click();
  await panel.getByText(internalName, { exact: true }).first().waitFor();
  await button(dashboard(test.page), "活动主页").click();
  await entered(test);
  await checkinDetails(test);
  assert(accessed(test).includes(peoplePath));
  await revisitCheckin(test);
}

async function approval(test) {
  setViewer(test, "pending");
  test.data["/me"] = { ...test.data["/me"], profile_published_at: date };
  await test.page.goto(origin + "/go?code=MAP234");
  await returned(test, joinTarget);
  await test.page.getByText("待审核 · 查看申请").first().waitFor();
  await restricted(test);
  await test.page.getByRole("tab", { name: "活动", exact: true }).click();
  setViewer(test, "active");
  await test.page.reload();
  await returned(test, joinTarget);
  assert.equal(new URL(test.page.url()).pathname, target);
  await memberAccess(test);
}

async function visit(test, state, visibility) {
  test.visitStart = test.calls.length;
  setViewer(test, state, visibility);
  await test.page.goto(origin + "/go?code=MAP234");
  await returned(test, joinTarget);
}

async function rejected(test) {
  await visit(test, "left");
  await restricted(test);
}

async function removed(test) {
  await visit(test, "removed");
  await restricted(test);
}

async function noMembership(test) {
  await visit(test, null);
  await restricted(test);
}

async function publicInvitation(test) {
  await visit(test, "removed", "public");
  const panel = await openPeople(test);
  await button(panel, "名单").click();
  await panel.getByText(publicName, { exact: true }).first().waitFor();
  assert(!(await panel.textContent()).includes(internalName));
  assert(accessed(test).includes(peoplePath));
  assert(!accessed(test).some((key) => key.endsWith("/activities")));
  await outside(test);
}

async function organizerOnly(test) {
  await visit(test, "active", "organizer");
  const main = dashboard(test.page);
  assert.equal(await button(main, "参加者").count(), 0);
  await test.page.evaluate(() => {
    location.hash = "members";
  });
  const panel = main.locator(".ev-people");
  await panel.getByText(/只有主办方/).waitFor();
  assert(!accessed(test).includes(peoplePath));
  assert(!(await panel.textContent()).includes(internalName));
}

async function holdList(test, state, visibility) {
  test.hold = peoplePath;
  const started = test.page.waitForRequest(origin + "/api" + peoplePath);
  await visit(test, state, visibility);
  const panel = await openPeople(test);
  await started;
  await panel.getByText("正在看看都有谁…").waitFor();
  return panel;
}

async function accessRevoked(test) {
  await holdList(test, "active", "members");
  const since = test.calls.length;
  await visit(test, "removed");
  test.resume();
  await restricted(test, since);
}

async function delayedMemberList(test) {
  const panel = await holdList(test, "removed", "public");
  test.data[peoplePath] = people("members");
  test.resume();
  await panel.getByText(/刷新再试/).waitFor();
  assert(!(await panel.textContent()).includes(internalName));
  assert(!(await panel.textContent()).includes(publicName));
}

async function manualInvitation(test) {
  setViewer(test, null);
  const { page, calls } = test;
  await page.goto(origin + "/register");
  await page.getByPlaceholder("名字或昵称").fill("林禾");
  await button(page, "下一步").click();
  await fillRegistrationContact(page);
  await page.getByLabel("活动邀请码").fill("map234");
  await page.locator('#invite-status[data-state="ok"]').waitFor();
  const agreements = page.locator('input[type="checkbox"]');
  for (let index = 0; index < 2; index++) await agreements.nth(index).check({ force: true });
  await button(page, "进入活动").click();
  await returned(test, joinTarget);
  const write = calls.find(({ key }) => key === "/auth/register");
  assert(!("invite_code" in JSON.parse(write.body)));
}

async function activeRosterLink(test) {
  setViewer(test, "active");
  const { page } = test;
  await page.addInitScript(
    (value) => sessionStorage.setItem("jiaoji-roster-link:MAP234", value),
    roster,
  );
  await page.goto(origin + target + "?roster=" + roster + "&join=1#home");
  await entered(test);
  await page.waitForURL(origin + target + "#home");
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("jiaoji-roster-link:MAP234")),
    null,
  );
  assert(!test.calls.some(({ key }) => key.endsWith("/join") || key.startsWith("/roster/")));
  assert.equal(await page.locator("dialog[open]").count(), 0);
}

async function expiredRegistration(test) {
  setViewer(test, "active");
  test.data["/auth/registration"] = { ...test.data["/auth/registration"], return_to: joinTarget };
  await test.page.route(origin + "/api/auth/register", (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: "unauthorized", message: "需要重新登录" } },
    }),
  );
  await routeLogin(test, false);
  await test.page.goto(origin + "/register");
  await submitted(test);
  await button(test.page, "重新登录").click();
  await returned(test, joinTarget);
  assert.deepEqual(test.logins, [joinTarget]);
}

async function lazyScripts(test) {
  setViewer(test, null);
  const { page } = test;
  const resume = await delayScripts(page);
  const join = button(page, "申请参加");
  try {
    await page.goto(origin + target, { waitUntil: "commit" });
    await join.waitFor({ state: "attached" });
    assert(await join.isDisabled(), "报名按钮尚不能响应，请勿提前启用");
  } finally {
    resume();
  }
  await join.click();
  await button(page.getByRole("dialog", { name: "报名参加" }), "申请参加").waitFor();
  assert(!test.calls.some(({ key }) => key.endsWith("/join")));
}

async function unspecified(test) {
  const forward = cases.find(([id]) => id === "go")[3];
  await test.page.goto(origin + "/go");
  await forward(test);
  assert(!test.calls.some(({ key }) => key === "/me/onboarding"));
}

async function exercise(browser, viewport, fixture, scenario) {
  const test = await setup(browser, viewport);
  test.fixture = fixture;
  test.participant = test.data["/events"].joined[0];
  test.logins = [];
  test.requested = [];
  test.page.on("request", (request) => {
    if (!request.isNavigationRequest()) return;
    const url = new URL(request.url());
    test.requested.push(url.pathname + url.search);
  });
  try {
    await configureMember(test, () => fixture.state === "active", scenario === approval);
    await test.page.context().addCookies([returnCookie]);
    const registered = [newAccount, manualInvitation, rosterRegistration].includes(scenario);
    const writes =
      registered || scenario === expiredRegistration ? await contactFixture(test, origin) : [];
    await scenario(test);
    assert.deepEqual(writes, registered ? ["POST"] : []);
    console.info("ok", viewport.width, scenario.name);
  } catch (error) {
    console.error(viewport.width, scenario.name, new URL(test.page.url()).pathname);
    throw error;
  } finally {
    await finish(test);
  }
}

const fixture = { state: null };
const server = await startServer(fixture);
try {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
    headless: true,
  });
  try {
    const scenarios = [
      unspecified,
      lazyScripts,
      newAccount,
      manualInvitation,
      rosterRegistration,
      existingMember,
      activeRosterLink,
      approval,
      rejected,
      removed,
      noMembership,
      publicInvitation,
      organizerOnly,
      delayedMemberList,
      accessRevoked,
      expiredRegistration,
    ];
    for (const viewport of screens) {
      for (const scenario of scenarios) await exercise(browser, viewport, fixture, scenario);
    }
  } finally {
    await browser.close();
  }
} finally {
  server.close();
}
