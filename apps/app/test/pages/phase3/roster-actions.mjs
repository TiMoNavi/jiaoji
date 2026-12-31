import assert from "node:assert/strict";
import { openTab } from "../organizer-navigation.mjs";
import { readFile } from "node:fs/promises";
import { origin } from "./backend.mjs";
import { applications, duties, file } from "./roster-data.mjs";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const choice = (scope, name) => scope.getByRole("combobox", { name, exact: true });
const mode = (scope) => choice(scope, "核验通过后");
const roster = (page) => page.locator("#event-roster");
const members = (page) => page.locator("#event-members");
const person = (panel, name) => panel.locator("tbody tr").filter({ hasText: name });
const application = (panel, applicant) =>
  panel.getByRole("group", { name: new RegExp(applicant.reference) });

async function organize({ page, state }, section = "roster") {
  await page.goto(origin + "/organizer/" + state.event.id + "#event-" + section);
  await page.locator("#event-" + section).waitFor();
}

export async function importList(owner) {
  const { page, picture } = owner;
  await organize(owner);
  const panel = roster(page);
  await panel.locator("input[type=file]").setInputFiles(file);
  const form = panel.locator("form");
  const submit = button(form, "导入");
  await form.getByText(/纸桥课虚构名单\.csv.*2 行/).waitFor();
  await form.locator("select.ap-select:enabled").waitFor();
  assert.equal(await choice(form, "学号").inputValue(), "student_id");
  await choice(form, "课程小组").selectOption("class_name");
  await form.getByRole("checkbox", { name: "手机号" }).uncheck();
  await form.getByRole("checkbox", { name: /只用学号/ }).check();
  await mode(form).selectOption("prefill");
  await form.getByText(/已对应 4 列/).waitFor();
  assert(await submit.isDisabled());
  await picture("columns", panel);
  await form.getByRole("checkbox", { name: /我已告知/ }).check();
  assert(await submit.isEnabled());
  await picture("consent", submit, "center");
  await submit.click();
  await panel.getByText(/新增 2 人/).waitFor();
  await panel.getByText(/共 2 人，已认领 0/).waitFor();
  assert.equal(await mode(panel).inputValue(), "prefill");
  assert.match(await panel.innerText(), /不自动授予任何职责/);
  assert.equal(await panel.getByRole("button", { name: /生成核验码|生成个人链接/ }).count(), 0);
  await picture("prefill", panel);
}

export async function directEntry({ page, picture }) {
  const panel = roster(page);
  await mode(panel).selectOption("admit");
  await panel.getByText(/名单直通免审核/).waitFor();
  assert.equal(await mode(panel).inputValue(), "admit");
  await picture("direct", panel);
}

async function apply({ page, picture, state, actor }) {
  const direct = actor === "direct";
  const row = state.overview.entries[direct ? 1 : 0];
  await page.goto(origin + "/e/" + state.event.code);
  await button(page, "核对名单").click();
  const dialog = page.getByRole("dialog", { name: "名单核验" });
  await dialog.getByText(/须由主办方人工核对/).waitFor();
  assert.match(await dialog.innerText(), direct ? /即可直接入场/ : /不会自动报名或授予活动职责/);
  await dialog.getByLabel("学号", { exact: true }).fill(row.student_id);
  await picture(actor + "-verify", dialog);
  await button(dialog, "核验").click();
  await dialog.getByText(/等待主办方核对/).waitFor();
  const text = await dialog.innerText();
  assert(text.includes(applications[direct ? 2 : 0].reference));
  assert(!text.includes(applications[1].reference));
  assert.match(text, /不能当作入场凭据/);
  assert.doesNotMatch(text, /叶栖月|林知羽|纸桥[一二]班|已入场/);
  assert.equal(await dialog.getByLabel("姓名").count(), 0);
  assert.equal(await button(dialog, "进入活动").count(), 0);
  await picture(actor + "-waiting", dialog);
  return dialog;
}

async function distinguish({ page, picture }) {
  const panel = roster(page);
  const other = application(panel, applications[1]);
  const chosen = application(panel, applications[2]);
  await panel.getByText(/待核对 2 份申请/).waitFor();
  for (const [index, group] of [other, chosen].entries()) {
    assert.match(await group.innerText(), /初禾/);
    assert.equal(
      await group.locator("time").getAttribute("datetime"),
      applications[index + 1].submitted_at,
    );
  }
  assert.match(await panel.innerText(), /最多授予嘉宾职责/);
  await picture("same-name", other, "center");
  await button(other, "不是").click();
  await other.waitFor({ state: "detached" });
  await panel.getByText(/待核对 1 份申请/).waitFor();
  assert(await chosen.isVisible());
}

async function decide(owner, direct) {
  const { page, picture } = owner;
  await page.reload();
  const panel = roster(page);
  const applicant = applications[direct ? 2 : 0];
  const group = application(panel, applicant);
  await group.waitFor();
  if (direct) await distinguish(owner);
  else assert.match(await panel.innerText(), /确认后只填资料，不会自动入场或授予职责/);
  await picture(direct ? "confirm" : "prefill-review", group, "center");
  await button(group, "是本人").click();
  await panel.getByText(new RegExp("已认领：" + applicant.claimant)).waitFor();
  assert.equal(await panel.getByRole("group", { name: /核对号/ }).count(), 0);
  if (direct) {
    assert.match(await panel.innerText(), /名单标记“评委”/);
    await picture("claimed", panel);
  }
}

export async function manualReview(owner, applicant) {
  const { actor, state, picture } = applicant;
  const direct = actor === "direct";
  const dialog = await apply(applicant);
  await owner.page.bringToFront();
  await decide(owner, direct);
  await applicant.page.bringToFront();
  await button(dialog, "查看进度").click();
  await dialog.getByText(direct ? /已入场。/ : /已核对，还没报名/).waitFor();
  assert.equal(await dialog.getByLabel("姓名").inputValue(), direct ? "林知羽" : "叶栖月");
  assert.equal(await button(dialog, "进入活动").count(), direct ? 1 : 0);
  assert.doesNotMatch(await dialog.innerText(), /核对号|等待主办方核对/);
  await picture(actor + "-result", dialog);
  await owner.page.bringToFront();
  await openTab(owner.page, "报名的人");
  const panel = members(owner.page);
  await person(panel, state.people[0].display_name).waitFor();
  assert.equal(await person(panel, "七弦").count(), 0);
  assert.equal(await person(panel, "初禾").count(), direct ? 1 : 0);
  if (direct) {
    const admins = await administrators(owner.page);
    await person(admins, "初禾").locator(".attendee-duties").waitFor();
  } else await owner.page.locator('a[href="#event-roster"]').click();
}

async function exportMembers({ page, state, picture }) {
  const panel = members(page);
  await picture("export", panel);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    button(panel, "导出名单").click(),
  ]);
  assert.equal(file.suggestedFilename(), state.event.info.title + "-报名名单.csv");
  const csv = await readFile(await file.path(), "utf8");
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  assert.equal(header, "昵称,状态,入场时间");
  assert.deepEqual(
    rows,
    state.people.map((person) => [person.display_name, "已报名", person.joined_at].join(",")),
  );
  assert.doesNotMatch(csv, /DEMO-|0000-0000-|学号|姓名|核对号|手机|邮箱|@|七弦/);
}

async function administrators(page) {
  await openTab(page, "设置");
  await page.locator('a[href="#event-admins"]').click();
  const panel = page.locator("#event-admins");
  await panel.waitFor();
  return panel;
}

export async function roles(owner) {
  const { state, page, picture } = owner;
  const panel = page.locator("#event-admins");
  for (const [index, [key, label]] of duties.entries()) {
    const row = person(panel, state.people[index].display_name);
    await button(row, label).click();
    await row.getByRole("button", { name: label, pressed: true, exact: true }).waitFor();
    assert.deepEqual(state.people[index].duties, [key]);
    await picture("assign-" + key, row, "center");
  }
  assert.match(await panel.innerText(), /只有创建者能任免管理员/);
  await openTab(page, "报名的人");
  await exportMembers(owner);
}

export async function restore({ page, state, picture }) {
  const panel = members(page);
  const row = person(panel, state.people[1].display_name);
  await button(row, "移出").click();
  await picture("confirm-remove", row, "center");
  await button(row, "确认移出").click();
  await row.waitFor({ state: "detached" });
  await panel.getByRole("button", { name: /^已移出/ }).click();
  await button(row, "放回来").waitFor();
  assert.match(await panel.innerText(), /不会恢复原来的职责/);
  await picture("removed", panel);
  await button(row, "放回来").click();
  await row.waitFor({ state: "detached" });
  await panel.getByRole("button", { name: /^已报名/ }).click();
  await row.waitFor();
  const restored = person(await administrators(page), state.people[1].display_name);
  await restored.locator(".attendee-duties").waitFor();
  assert.equal(await restored.locator('.attendee-duties button[aria-pressed="false"]').count(), 4);
  await picture("restored", restored, "center");
}

export async function restricted(admin) {
  const { page, state, picture } = admin;
  await organize(admin, "members");
  const protectedRow = person(members(page), state.people[0].display_name);
  await protectedRow.getByText(/管理员 · 仅创建者可移出/).waitFor();
  assert.equal(await button(protectedRow, "移出").count(), 0);
  const panel = await administrators(page);
  const creatorOnly = person(panel, state.people[0].display_name);
  await creatorOnly.getByText(/管理员 · 只有创建者能调整/).waitFor();
  assert.equal(await creatorOnly.locator(".attendee-duties").count(), 0);
  const row = person(panel, state.people[1].display_name);
  assert(await button(row, "管理员").isDisabled());
  assert(await button(row, "工作人员").isEnabled());
  await picture("permissions", panel);
}
