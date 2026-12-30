import assert from "node:assert/strict";
import { button, link } from "./scenes/browser.mjs";
import { accounts, eventPath, manageUrl, site } from "./scenes/stage.mjs";
import { checkinCode } from "./scenes/scan.mjs";
import { people, scanToken } from "./admin-actions.mjs";
import { actor, choose, personRow, save } from "./admin-interactions.mjs";

const screenUrl = (state, item) =>
  manageUrl + "/checkin/" + item.id + "?code=" + state.event.member.code;
const qr = (root) => root.getByRole("img", { name: "签到二维码" });
const work = (page) => button(page, "打开工作人员工作台");
const denied = "需要本场工作人员权限，请联系主办方。";

function noNames(text) {
  for (const { display_name } of people) assert(!text.includes(display_name), "不应泄露成员姓名");
}

function deskReads(state, role) {
  return state.calls.filter((call) => call.role === role && call.path.endsWith("/people")).length;
}

async function project(ctx) {
  const { state, page, photo, panel } = ctx;
  await choose(ctx, state.gate);
  await link(panel, "打开签到大屏").click();
  await qr(page).waitFor();
  await button(page, "仅投签到画面").click();
  const projection = page.getByRole("dialog", { name: "签到投影" });
  await qr(projection).waitFor();
  const target = {
    event: state.event.home.event_id,
    activity: state.gate.id,
    t: scanToken,
    code: state.event.member.code,
  };
  const address = await checkinCode(qr(projection), target);
  assert.equal(await page.locator(".ec-screen .ec-work,.ec-screen .ec-desk").count(), 0);
  assert.equal(await projection.getByRole("button").count(), 1);
  noNames(await projection.innerText());
  await photo("projection");
  return address;
}

async function scan(ctx, address) {
  const { page, state, photo } = ctx;
  await page.goto(address);
  const receipt = page.locator('.jr-scene[data-page="true"]');
  const entry = link(receipt, "进入活动主页");
  await entry.waitFor();
  assert.equal(await entry.getAttribute("href"), "/e/" + state.event.member.code);
  const status = page.locator('.jr-announcement[role="status"]');
  const success = await status.innerText();
  assert.equal(success, "签到成功（13:20） · " + state.gate.title);
  assert.equal(await receipt.getByRole("heading", { level: 1 }).innerText(), "签到成功");
  assert.equal(await receipt.locator("time").innerText(), "13:20");
  await receipt.getByText(state.gate.title, { exact: true }).waitFor();
  await receipt.getByText("扫码签到", { exact: true }).waitFor();
  await photo("receipt", receipt);
  await page.reload();
  await entry.waitFor();
  assert.equal(await status.innerText(), success);
  assert.equal(state.gate.data.present.length, 1, "重复扫码不得重复计数");
  await entry.click();
  await page.locator("#member-quest").waitFor();
  state.expired = true;
  await page.goto(address);
  const expired = page.locator(".ec-receipt");
  await expired.getByText(/签到码已失效/).waitFor();
  assert.equal(await link(page, "进入活动主页").count(), 0);
  assert.equal(await receipt.count(), 0);
  await photo("expired", expired);
  state.expired = false;
}

async function checkAccess(ctx) {
  const { state, page, photo } = ctx;
  await page.goto(screenUrl(state, state.gate));
  const screen = page.locator(".ec-screen");
  await screen.getByText(denied).waitFor();
  assert.equal(await screen.locator("button:visible,svg,.ec-people").count(), 0);
  assert.equal(deskReads(state, "member"), 0);
  noNames(await screen.innerText());
  await photo("visitor-denied", screen);
}

async function desk(ctx) {
  const { state, page, photo } = ctx;
  await page.goto(screenUrl(state, state.gate));
  await qr(page).waitFor();
  assert.equal(deskReads(state, "leader"), 0, "主动打开工作台前不能加载名单");
  await work(page).click();
  const area = page.locator(".ec-desk");
  const scanned = personRow(area, accounts.member.display_name);
  await scanned.getByText(/扫码签到/).waitFor();
  assert.equal(await qr(page).count(), 0);
  await area.getByLabel("仅未签到").check();
  assert.equal(await scanned.count(), 0);
  await area.getByLabel("仅未签到").uncheck();
  await area.getByLabel("按名字查找").fill("知 遥");
  const judge = personRow(area, accounts.judge.display_name);
  await judge.waitFor();
  assert.equal(await area.locator(".ec-people > li").count(), 1);
  await save(ctx, button(judge, "补签"), /知遥.*补签/);
  await judge.getByText(/工作人员补签/).waitFor();
  assert.equal(state.gate.data.present.length, 2);
  await photo("staff-checkin", area);
  await save(ctx, button(judge, "撤销"), /撤销.*知遥.*签到/);
  assert.deepEqual(
    state.gate.data.present.map((row) => row.user_id),
    [accounts.member.id],
  );
}

async function refusedRoster(ctx) {
  const { state, page, photo } = ctx;
  const desk = page.locator(".ec-desk");
  state.denyPeople = true;
  await button(desk, "刷新名单").click();
  const retry = button(desk, "重新核对名单");
  await retry.waitFor();
  assert.equal(await desk.locator(".ec-people").count(), 0);
  noNames(await desk.innerText());
  await photo("staff-access", desk);
  state.denyPeople = false;
  await retry.click();
  await personRow(desk, accounts.member.display_name).waitFor();
  await button(desk, "收起工作台").click();
  await qr(page).waitFor();
}

async function taskDesk(ctx) {
  const { state, page, photo } = ctx;
  const { tasks } = state.boards;
  const reads = deskReads(state, "leader");
  await page.goto(screenUrl(state, tasks) + "#desk");
  await work(page).waitFor();
  assert.equal(await qr(page).count(), 0);
  await work(page).click();
  const desk = page.locator(".ec-desk");
  const select = desk.getByLabel("要确认的任务");
  await select.waitFor();
  assert.equal(deskReads(state, "leader"), reads);
  await select.selectOption(tasks.config.tasks.at(-1).id);
  const judge = personRow(desk, accounts.judge.display_name);
  await judge.waitFor();
  assert.equal(await personRow(desk, accounts.leader.display_name).count(), 0);
  await save(ctx, button(judge, "确认打卡"), /知遥.*确认打卡/);
  await judge.getByText("已完成").waitFor();
  await photo("staff-tasks", desk);
  await desk.getByLabel("仅未完成").check();
  assert.equal(await judge.count(), 0);
  await desk.getByLabel("仅未完成").uncheck();
  await save(ctx, button(judge, "撤销"), /撤销.*知遥.*打卡/);
  await judge.getByText("未完成").waitFor();
}

async function withdraw(ctx) {
  const { state, page, photo } = ctx;
  await page.goto(screenUrl(state, state.gate));
  await button(page, "仅投签到画面").click();
  const projection = page.locator("dialog.ec-projector[open]");
  await qr(projection).waitFor();
  state.staff = false;
  await projection.getByText(/签到投影已暂停/).waitFor();
  assert.equal(
    await page.locator(".ec-screen svg,.ec-screen .ec-work,.ec-screen .ec-desk").count(),
    0,
  );
  noNames(await projection.innerText());
  await photo("projection-paused");
  await button(projection, "退出投影").click();
  await page.locator(".ec-screen").getByText(denied).waitFor();
  const members = state.calls.filter(
    (call) => call.role === "leader" && call.path === eventPath + "/members",
  );
  assert.equal(members.length, 0, "工作人员不可访问主办方成员接口");
}

export async function onsite(scope, host) {
  const address = await project(host);
  assert(address.startsWith(site + "/checkin?"));
  const attendee = await actor(scope, "member");
  await scan(attendee, address);
  await host.page.bringToFront();
  const projection = host.page.locator("dialog.ec-projector[open]");
  await projection.locator(".act-count b").filter({ hasText: /^1$/ }).waitFor();
  await button(projection, "退出投影").click();
  await work(host.page).waitFor();
  await checkAccess(attendee);
  const staff = await actor(scope, "leader");
  for (const test of [desk, refusedRoster, taskDesk, withdraw]) {
    await test(staff);
    console.info("现场工作台", staff.page.viewportSize().width, test.name);
  }
}
