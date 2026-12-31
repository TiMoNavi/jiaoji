import assert from "node:assert/strict";
import { button, click, link, manage, pause, show } from "./browser.mjs";
import { openTab, manualControls } from "../../organizer-navigation.mjs";
import { site } from "./stage.mjs";
import { checkinCode } from "./scan.mjs";
import { afterEvent, scanTarget } from "./onsite-data.mjs";
export { prepare } from "./onsite-data.mjs";

export const name = "05-onsite";

// 五次快照的时间来自同一场虚构黑客松，不把一天的时间跨度当成真实录制时长。
async function current(page, state) {
  const { home } = state.event;
  const title = page.locator("#member-quest");
  await title.filter({ hasText: home.main.headline }).waitFor();
  const label = home.phases[state.index].label;
  assert.equal(await page.locator(".mh-phases [aria-current=step]").innerText(), label);
  assert.equal(await page.locator(".mh-poster h1").getAttribute("aria-label"), home.poster.title);
  assert.equal(await page.locator(".mh-action").innerText(), home.main.button.label);
  const steps = await page.locator(".mh-steps button").allTextContents();
  assert.equal(steps.length, 3);
  home.main.steps.forEach(({ label }, i) => assert(steps[i].includes(label)));
  const slots = await page
    .locator(".mh-slot")
    .evaluateAll((items) => items.map((item) => [item.dataset.kind, item.dataset.status]));
  assert.deepEqual(
    slots,
    home.slots.map(({ kind, status }) => [kind, status]),
  );
  const find = page.locator(".mh-profile + .mh-find");
  if (!home.ended) await find.getByText("活动助手", { exact: true }).waitFor();
  const expected = home.recommend.state === "locked" ? "问活动" : home.recommend.goal;
  assert((await find.innerText()).includes(expected));
  const mode = home.schedule;
  const point = mode.current ?? mode.previous ?? mode.upcoming[0];
  assert((await page.locator(".mh-agenda").innerText()).includes(point.title));
  await pause(page, 2250);
  await show(page, page.locator(".mh-tools"), 1850);
  await show(page, page.locator(".mh-agenda"), 1750);
}

async function switchPhase(host, state, index) {
  const timeline = host.locator("#event-timeline");
  const phase = state.event.home.phases[index];
  const date = new Date(state.events[index].home.as_of);
  await host.clock.setFixedTime(date);
  await openTab(host, "现场");
  const select = await manualControls(host);
  await show(host, select, 1100);
  await select.selectOption(phase.id);
  const dialog = host.getByRole("dialog");
  await dialog.getByText(new RegExp(phase.label)).first().waitFor();
  const next = button(dialog, "确认切换");
  await pause(host, 1100);
  await click(next);
  await timeline.locator('[aria-current="step"] b').filter({ hasText: phase.label }).waitFor();
  await host
    .getByRole("status")
    .filter({ hasText: "已切换到“" + phase.label + "”。" })
    .waitFor();
  assert.equal(state.index, index);
  await pause(host, 1550);
}

async function projection(host, state) {
  const gate = host.locator(".ec-picker .ec-module").filter({ hasText: state.gate.title });
  await show(host, gate, 1150);
  await click(gate);
  const open = link(host, "打开签到大屏");
  await show(host, open, 1200);
  await click(open);
  const qr = host.getByRole("img", { name: "签到二维码" });
  await qr.waitFor();
  const address = await checkinCode(qr, scanTarget(state));
  await show(host, host.locator(".ec-projection"), 2250);
  return address;
}

async function scan(host, attendee, state, focus) {
  const address = await projection(host, state);
  await attendee.goto(address);
  const enter = link(attendee, "进入活动主页");
  await enter.waitFor();
  assert(state.scanned);
  await focus(attendee);
  await attendee.getByText(/签到成功/).waitFor();
  await pause(attendee, 1950);
  await host.locator(".ec-projection .act-count b").filter({ hasText: /^1$/ }).waitFor();
  await focus(host);
  await pause(host, 1350);
  await focus(attendee);
  await click(enter);
}

async function receive(page, state) {
  const bell = page.locator(".mh-bell");
  await bell.waitFor();
  await pause(page, 1550);
  await click(bell);
  const news = page.locator(".mh-news-center");
  const item = button(news, /未读，活动已切换时段/);
  await item.waitFor();
  await pause(page, 1850);
  await click(item);
  await page.locator(".mh-details").waitFor();
  assert.equal(state.event.home.notifications.unread_count, 0);
  await pause(page, 1400);
  await click(button(page, "活动主页"));
}

async function later(host, attendee, state, focus) {
  await focus(host);
  await show(host, link(host, "返回管理页"), 1100);
  await click(link(host, "返回管理页"));
  await host.locator(".console-tabs").waitFor();
  for (const index of [2, 3, 4]) {
    if (index < 4) {
      if (index === 3) await focus(host);
      await switchPhase(host, state, index);
    } else afterEvent(state);
    await attendee.clock.setFixedTime(new Date(state.event.home.as_of));
    await attendee.goto(site + state.event.route);
    await attendee.locator("#member-quest").waitFor();
    if (index < 4) await focus(attendee);
    await current(attendee, state);
  }
}

export async function play({ state, open, record }) {
  const host = await open("host");
  await manage(host);
  const entry = await open("member");
  await entry.goto(site + state.event.route);
  await entry.locator("#member-quest").waitFor();
  return record(entry, async ({ focus }) => {
    await current(entry, state);
    await focus(host);
    await entry.close();
    await switchPhase(host, state, 1);
    const attendee = await open("member");
    await scan(host, attendee, state, focus);
    await receive(attendee, state);
    await current(attendee, state);
    await later(host, attendee, state, focus);
  });
}
