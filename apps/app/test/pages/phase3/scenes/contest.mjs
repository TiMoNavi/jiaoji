import assert from "node:assert/strict";
import { button, click, manage, pause, show } from "./browser.mjs";
import { build, demo, note, project, team } from "./contest-data.mjs";
import { key, site } from "./stage.mjs";
export { prepare } from "./contest-data.mjs";

export const name = "06-contest";
const panel = (page) => page.locator(".ac-member");
const card = (page, id) => panel(page).locator('.ac-card[data-ac-target="' + id + '"]');

async function write(form, label, text) {
  await form.getByLabel(label).fill(text);
  await form.page().waitForTimeout(420);
}

async function create(leader, state) {
  await pause(leader, 1750);
  await click(leader.locator(".mh-action"));
  const create = button(panel(leader), "建一支队伍");
  await show(leader, create, 1250);
  await click(create);
  const form = panel(leader).locator("form.ac-form");
  await write(form, "队名", team.name);
  await write(form, "招募说明", team.recruiting);
  await write(form, /缺口/, team.gaps.join("、"));
  await show(leader, form, 1850);
  await click(button(form, "确认建队"));
  await panel(leader)
    .getByText(/已建队，/)
    .waitFor();
  const own = card(leader, state.boards.group.id);
  assert.equal(await own.getAttribute("data-mine"), "true");
  await show(leader, own, 1550);
}

async function apply(member, state, focus) {
  await member.goto(site + state.event.route + "#team");
  const group = card(member, state.boards.group.id);
  const apply = button(group, "申请加入");
  await apply.waitFor();
  await focus(member);
  await show(member, group, 1550);
  assert.equal(await group.getAttribute("data-mine"), "false");
  await click(apply);
  await write(group, /的留言/, note);
  await show(member, group.locator("form.ac-form"), 1500);
  await click(button(group, "发送申请"));
  await group.getByText(/待队长处理/).waitFor();
  await pause(member, 1400);
}

async function accept(leader, state, focus) {
  await leader.reload();
  const own = card(leader, state.boards.group.id);
  await own.getByText(note, { exact: true }).waitFor();
  await focus(leader);
  await show(leader, own.locator(".ac-applicants"), 1800);
  await click(button(own, "同意入队"));
  await panel(leader).getByText("已同意入队", { exact: true }).waitFor();
  assert(state.accepted);
  await show(leader, own, 1550);
}

async function submit(leader, state) {
  build(state);
  await leader.clock.setFixedTime(new Date(state.event.home.as_of));
  await click(button(leader, "活动主页"));
  const primary = leader.locator(".mh-action").filter({ hasText: "提交作品" });
  await primary.waitFor();
  await pause(leader, 1750);
  await click(primary);
  const compose = button(panel(leader), "提交作品");
  await show(leader, compose, 1250);
  await click(compose);
  const form = panel(leader).locator("form.ac-form");
  await write(form, "作品名称", project.title);
  await write(form, "作品简介", project.summary);
  await write(form, /缺口/, project.gaps.join("、"));
  await show(leader, form, 1950);
  await click(button(form, "提交作品"));
  await panel(leader)
    .getByText(/作品已提交/)
    .waitFor();
  const entry = card(leader, key(7));
  await entry.getByText("本队作品", { exact: true }).waitFor();
  assert(state.submitted);
  await show(leader, entry, 1750);
}

async function score(judge, id, first, second) {
  const entry = card(judge, id);
  const form = entry.locator(".ac-score");
  await show(judge, entry, 1650);
  const fields = form.locator('input[type="number"]');
  assert.equal(await fields.count(), 2);
  await fields.first().fill(String(first));
  await judge.waitForTimeout(550);
  await fields.last().fill(String(second));
  await pause(judge, 1500);
  await click(button(form, "提交评分"));
  await form.getByText("已评分 · " + (first + second) + " 分", { exact: true }).waitFor();
  await pause(judge, 1450);
}

async function review(judge, state, focus) {
  await judge.goto(site + state.event.route + "#contest");
  await panel(judge)
    .getByText(/评委 · 已评 0/)
    .waitFor();
  assert.equal(await panel(judge).locator(".ac-ranking").count(), 0);
  await focus(judge);
  await pause(judge, 1400);
  await score(judge, key(7), 9, 10);
  await score(judge, key(62), 8, 9);
  await panel(judge)
    .getByText(/评委 · 已评 2/)
    .waitFor();
}

async function publish(host, state, focus) {
  await manage(host, "#event-activity-" + state.ids.contest);
  const panel = host.locator("#event-activity-" + state.ids.contest);
  const preview = panel.getByText("实时汇总 · 仅管理者可见", { exact: true });
  await preview.waitFor();
  await focus(host);
  await show(host, preview, 1750);
  const publish = button(panel, "公布名次");
  await show(host, publish, 1300);
  const answer = host.waitForEvent("dialog").then(async (dialog) => {
    const valid = dialog.type() === "confirm" && dialog.message().includes("确认公布");
    if (valid) await dialog.accept();
    else await dialog.dismiss();
    assert(valid, "需要确认本次公布名次");
  });
  await Promise.all([answer, click(publish)]);
  await button(panel, "撤回公布").waitFor();
  assert.equal(state.cursor, 7);
  await pause(host, 1750);
}

async function results(member, state, focus) {
  await member.clock.setFixedTime(new Date(state.event.home.as_of));
  await member.goto(site + state.event.route + "#contest");
  const ranking = panel(member).locator(".ac-ranking");
  const rows = ranking.locator(".ac-result");
  await rows.nth(1).waitFor();
  assert.equal(await rows.count(), 2);
  const first = await rows.first().innerText();
  assert(first.includes(project.title) && first.includes("第 1 名") && first.includes("19 分"));
  assert((await rows.last().innerText()).includes("17 分"));
  assert.equal(await panel(member).locator(".ac-score").count(), 0);
  await focus(member);
  await show(member, ranking, 2450);
}

export async function play({ state, open, record }) {
  const leader = await open("leader");
  const member = await open("member");
  await leader.goto(site + state.event.route);
  await leader.locator(".mh-action").filter({ hasText: "去组队" }).waitFor();
  return record(leader, async ({ focus }) => {
    await create(leader, state);
    await apply(member, state, focus);
    await accept(leader, state, focus);
    await submit(leader, state);
    demo(state);
    const judge = await open("judge");
    await review(judge, state, focus);
    const host = await open("host");
    await publish(host, state, focus);
    await results(member, state, focus);
  });
}
