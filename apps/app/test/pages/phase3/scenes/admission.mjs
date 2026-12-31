import assert from "node:assert/strict";
import { fixtureCookie } from "../backend.mjs";
import { confirmContact, fillRegistrationContact } from "../../registration.mjs";
import { accounts, eventPath, invitePath, sample, setViewer, site, stage } from "./stage.mjs";
import { button, click, manage, pause, show } from "./browser.mjs";
import { invitationCode } from "./scan.mjs";
import { venue } from "./venue.mjs";

export const name = "02-admission";

function login(state, { path, url }) {
  if (path === "/account/me" && !state.registered) {
    return { status: 401, json: { error: { code: "unauthorized", message: "请先登录" } } };
  }
  if (path === "/auth/login") {
    state.returnTo = url.searchParams.get("return_to");
    assert.equal(state.returnTo, state.event.route + "?join=1");
    // 浏览器会把 303 的下一跳当作同一个请求，绕过 Playwright 的本机路由。
    // 回调使用无内容的刷新响应，确保注册页仍然只从本机读取。
    return {
      status: 200,
      contentType: "text/html",
      headers: { refresh: "0;url=/register" },
      body: "",
    };
  }
  if (path === "/auth/registration") {
    assert(state.returnTo && !state.registered);
    return { json: { ...sample[path], return_to: state.returnTo } };
  }
  if (path === "/roster/lookup") {
    assert.equal(url.searchParams.get("code"), state.event.member.code);
    assert(state.registered);
    return { json: { ...sample[path], title: state.event.home.poster.title } };
  }
  if (path === eventPath + "/roster/form/mine") {
    assert(state.registered);
    return { json: { enabled: false, complete: true } };
  }
}

async function register(state, { body, page }) {
  assert(!state.registered);
  assert.deepEqual(body, {
    display_name: accounts.member.display_name,
    privacy_version: "p1",
    terms_version: "t1",
  });
  state.registered = true;
  await page.context().addCookies([fixtureCookie]);
  return { json: { ...sample["/auth/register"], id: accounts.member.id } };
}

function respond(state, call) {
  const { role, method, path, body } = call;
  if (role === "member") {
    if (method === "GET") return login(state, call);
    if (method === "POST" && path === "/auth/register") return register(state, call);
    if (method === "POST" && path === "/me/contacts") {
      assert(state.registered && !state.contact);
      state.contact = true;
      return confirmContact(body, accounts.member.id);
    }
    if (method === "POST" && path === invitePath + "/join") {
      assert(state.registered && state.membership === null);
      setViewer(state, "pending");
      return { json: { state: "pending" } };
    }
  }
  if (
    role === "host" &&
    method === "PATCH" &&
    path === eventPath + "/members/" + accounts.member.id
  ) {
    assert.equal(state.membership, "pending");
    assert.deepEqual(body, { action: "approve", undoable: true });
    setViewer(state, "active");
    return { json: { state: "active" } };
  }
}

// 此段为浏览器接口测试。只模拟第三方登录回调和虚构账号的读写结果，页面与表单走真实产品。
export async function prepare() {
  const state = await stage([0, 1, 2, 3, 4], null);
  venue(state);
  state.respond = (call) => respond(state, call);
  state.event.home.notifications = { unread_count: 0, items: [] };
  return state;
}

async function invitation(host, state) {
  await show(host, host.locator(".org-poster"));
  await click(button(host, "海报与二维码"));
  const poster = host.getByRole("dialog", { name: "活动海报" });
  const image = poster.locator("img");
  await image.waitFor();
  const address = await invitationCode(image, state.event.route);
  await pause(host, 2400);
  return address;
}

async function submitRegistration(page) {
  const nickname = page.getByPlaceholder("名字或昵称");
  await nickname.waitFor();
  await pause(page, 1300);
  await nickname.fill(accounts.member.display_name);
  await pause(page, 1100);
  await click(button(page, "下一步"));
  await fillRegistrationContact(page, pause);
  const agree = page.getByRole("checkbox");
  await agree.nth(1).waitFor();
  assert.equal(await page.getByLabel("活动邀请码").count(), 0);
  await pause(page, 1600);
  await agree.first().check();
  await page.waitForTimeout(420);
  await agree.nth(1).check();
  await pause(page, 1100);
  await click(button(page, "完成注册"));
}

async function apply(page, state) {
  const join = button(page, "申请参加");
  await join.waitFor();
  await pause(page, 1800);
  await click(join);
  await submitRegistration(page);
  const confirm = button(page.getByRole("dialog", { name: "报名参加" }), "申请参加");
  await confirm.waitFor();
  assert(state.registered && state.contact && state.membership === null);
  assert.equal(new URL(page.url()).pathname, state.event.route);
  await pause(page, 1800);
  await click(confirm);
  await page.getByRole("dialog", { name: "申请已提交" }).waitFor();
  await button(page, "刷新进度").waitFor();
  assert.equal(state.membership, "pending");
  assert.equal(await page.locator("main.mh").count(), 0);
  assert(!state.calls.some((c) => c.role === "member" && c.path.endsWith("/home")));
  await pause(page, 2300);
}

async function approve(host, state) {
  const list = host.locator("#event-members");
  const row = list
    .locator('[data-state="pending"]')
    .filter({ hasText: accounts.member.display_name });
  await row.waitFor();
  await show(host, list, 2000);
  await click(button(row, "通过"));
  await list.getByText("都审完了。").waitFor();
  await list.getByRole("button", { name: /^已报名/ }).click();
  await list
    .locator('tr[data-state="active"]')
    .filter({ hasText: accounts.member.display_name })
    .waitFor();
  assert.equal(state.membership, "active");
  await pause(host, 1400);
}

async function enter(page, state) {
  await pause(page, 1150);
  await click(button(page, "刷新进度"));
  const root = page.locator('main.mh[data-event-id="' + state.event.home.event_id + '"]');
  await root.locator("#member-quest").waitFor();
  assert.equal(page.url(), site + state.event.route);
  assert.equal(state.event.home.profile.state, "empty");
  assert.equal(await root.locator(".mh-slot").count(), 8);
  assert.equal(await root.locator(".mh-features .mh-locked").count(), 1);
  await pause(page, 2150);
  await show(page, root.locator(".mh-tools"), 1850);
  await click(root.locator('.mh-slot[data-kind="schedule"]'));
  const agenda = root.locator(".ac-schedule");
  await agenda.getByText(state.event.home.schedule.upcoming[0].title, { exact: true }).waitFor();
  assert.equal(await agenda.locator(".ac-session").count(), 4);
  await pause(page, 2150);
  await click(button(page, "活动主页"));
  await root.locator("#member-quest").waitFor();
  await pause(page, 1500);
}

export async function play({ state, open, record }) {
  const host = await open("host");
  const guest = await open("member", false);
  await manage(host, "#event-invite");
  return record(host, async ({ focus }) => {
    const address = await invitation(host, state);
    await guest.goto(address);
    await focus(guest);
    await apply(guest, state);
    await manage(host, "#event-members");
    await focus(host);
    await approve(host, state);
    await focus(guest);
    await enter(guest, state);
    assert(state.api.requests.some((row) => row.path === "/api" + invitePath && !row.signed));
  });
}
