import assert from "node:assert/strict";
import { origin } from "./backend.mjs";
import { base, roster, pagePath, overview, sample } from "./enrollment-backend.mjs";
import { me } from "./fixtures.mjs";
import {
  button,
  choose,
  field,
  invitationReady,
  preview,
  schedule,
  step,
} from "./creation-flow.mjs";
import { checkTab, openTab, openEditor } from "./organizer-navigation.mjs";

const choice = (scope, name) => scope.getByRole("combobox", { name, exact: true });
const failed = (scope) => scope.getByRole("alert").filter({ hasText: "示例保存失败" }).waitFor();
const writes = (fixture, req) => fixture.sent.filter((entry) => entry.req === req);
const releases = (fixture) => writes(fixture, "POST " + base + "/publish").length;
async function manage(page, anchor = "overview") {
  // 每一个场景都换过服务器上的样例，只跳锚点不会重读活动和名单。
  await page.goto("about:blank");
  await page.goto(origin + pagePath + "#event-" + anchor);
}
const title = "河岸创作夜";
const corrected = "青禾 学号 RQ06\n芦青 学号 RQ07\n白芷 学号 RQ08";

async function academyTemplate(page) {
  await page.goto(origin + "/organizer/new/form");
  const form = await step(page, 1);
  await choose(form, "课程培训", "只限名单");
  await button(form, "下一步").click();
  await step(page, 2);
  await field(form, "活动叫什么").fill(title);
  await form.getByLabel(/介绍一下/).fill("和朋友一起画河道图");
  await schedule(form, "2031-01-18", "08:00", "18:00");
  await field(form, "在哪里").fill("青苇工坊");
  await preview(page, title, "核对名单并报名");
  return form;
}

async function correctList(page, dialog) {
  const input = dialog.getByLabel(/粘贴名单/);
  const before = "青禾 学号 RQ06\n芦青\n白芷 学号 RQ08";
  await input.fill(before);
  await button(dialog, "完成").click();
  await dialog
    .getByRole("alert")
    .filter({ hasText: /第 2 行请写姓名和正确的手机号或学号/ })
    .waitFor();
  assert.equal(await input.getAttribute("aria-invalid"), "true");
  const end = before.indexOf("\n白芷");
  assert.deepEqual(
    await input.evaluate((node) => [
      node === document.activeElement,
      node.selectionStart,
      node.selectionEnd,
    ]),
    [true, end, end],
  );
  await page.keyboard.insertText(" 学号 RQ07");
  assert.equal(await input.inputValue(), corrected);
  await dialog.getByRole("status").filter({ hasText: "共 3 人" }).waitFor();
}

async function confirmList(form, dialog) {
  await dialog.getByRole("checkbox", { name: /我已告知/ }).check();
  await button(dialog, "完成").click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(await form.locator(".ce-summary").getByText("3 人", { exact: true }).count(), 1);
}

async function pasteList(page, form, fixture) {
  await button(form, "补上名单就能发布").click();
  const dialog = page.getByRole("dialog", { name: "修改活动信息" });
  await correctList(page, dialog);
  await button(dialog, "完成").click();
  const consent = dialog.getByRole("checkbox", { name: /我已告知/ });
  await dialog.getByRole("alert").filter({ hasText: "请先告知名单上的人，再勾选确认" }).waitFor();
  assert.equal(await consent.isChecked(), false);
  assert.equal(await consent.getAttribute("aria-invalid"), "true");
  assert(await consent.evaluate((node) => node === document.activeElement));
  await confirmList(form, dialog);
  await button(form, "上一步").click();
  await step(page, 2);
  const informed = form.getByRole("checkbox", { name: /我已告知/ });
  assert(await informed.isChecked());
  await informed.uncheck();
  await preview(page, title, "核对名单并报名");
  await button(form, "核对名单就能发布").click();
  assert.equal(await dialog.getByLabel(/粘贴名单/).inputValue(), corrected);
  assert.equal(await consent.isChecked(), false);
  await confirmList(form, dialog);
  assert.equal(writes(fixture, "POST /events").length, 0);
  assert.equal(writes(fixture, "POST " + roster + "/import").length, 0);
  assert.equal(releases(fixture), 0);
}

async function creation({ page, sample: fixture }) {
  fixture.overview = overview(true, [], []);
  const form = await academyTemplate(page);
  await pasteList(page, form, fixture);
  fixture.fail.add("POST /events");
  await button(form, "发布").click();
  await failed(form);
  assert.equal(await form.locator(".ce-cover h3").innerText(), title);
  assert.match(await form.locator(".ce-summary").innerText(), /只限名单/);
  assert.equal(releases(fixture), 0);
  assert.equal(writes(fixture, "POST " + roster + "/import").length, 0);
  fixture.fail.clear();
  await button(form, "发布").click();
  await form.getByRole("heading", { name: "发布好了" }).waitFor();
  await invitationReady(page, "/organizer/new/form", fixture.event, "核对名单并报名");
  verifyPublication(fixture);
}

function verifyPublication(fixture) {
  const attempts = writes(fixture, "POST /events");
  assert.equal(attempts.length, 2);
  const { join_policy, location, description, template_id, kind, request_id } =
    attempts.at(-1).body;
  assert.deepEqual([template_id, kind], ["academy", "custom"]);
  assert(request_id && request_id === attempts[0].body.request_id);
  assert.deepEqual(attempts[0].body, attempts[1].body);
  assert.deepEqual(
    [join_policy, location, description],
    ["roster", "青苇工坊", "和朋友一起画河道图"],
  );
  verifyPastedRoster(fixture, request_id);
}

function verifyPastedRoster(fixture, request_id) {
  const imports = writes(fixture, "POST " + roster + "/import");
  assert.equal(imports.length, 1);
  const { content, ...settings } = imports[0].body;
  assert.deepEqual(settings, {
    filename: "名单.csv",
    mapping: { 姓名: "name", 手机: "phone", 学号: "student_id" },
    methods: ["student"],
    informed: true,
    admits: true,
    initial_setup: { request_id, expected_user_id: me.id },
  });
  assert.equal(
    Buffer.from(content, "base64").toString(),
    "姓名,手机,学号\r\n青禾,,RQ06\r\n芦青,,RQ07\r\n白芷,,RQ08",
  );
  const { roster_receipt } = imports[0].response;
  assert(roster_receipt && roster_receipt !== request_id);
  assert.equal(releases(fixture), 1);
  const [publication] = writes(fixture, "POST " + base + "/publish");
  assert.deepEqual(publication.body.registration, { form_version: 0, roster_receipt });
  const split = fixture.sent.indexOf(publication);
  const isRosterRead = (entry) => entry.req === "GET " + roster;
  const before = fixture.sent.slice(0, split).filter(isRosterRead);
  const after = fixture.sent.slice(split + 1).filter(isRosterRead);
  assert(before.some((entry) => entry.response.total === 3));
  assert(before.every((entry) => !Object.hasOwn(entry.response, "roster_receipt")));
  assert(after.length && after.every((entry) => entry.response.roster_receipt === roster_receipt));
}

async function importFile(page, fixture) {
  const panel = page.locator("#event-roster");
  await checkTab(page, "报名的人");
  await panel.locator("input[type=file]").setInputFiles(sample);
  const form = panel.locator("form");
  const method = form.getByRole("checkbox", { name: "学号 + 核验码" });
  await method.check();
  await form.getByRole("checkbox", { name: "手机号" }).uncheck();
  assert(await button(form, "导入").isDisabled());
  assert(await choice(form, "核验通过后").isDisabled());
  await form.getByRole("checkbox", { name: /我已告知/ }).check();
  const submit = "POST " + roster + "/import";
  const previous = writes(fixture, submit).length;
  fixture.fail.add(submit);
  await button(form, "导入").click();
  await failed(panel);
  assert(await method.isChecked());
  fixture.fail.clear();
  await button(form, "导入").click();
  await panel.getByText("新增 1 人", { exact: false }).waitFor();
  const attempts = writes(fixture, submit).slice(previous);
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts[0].body, attempts[1].body);
  assert.equal(Object.hasOwn(attempts[1].response, "roster_receipt"), false);
  const { methods, informed, admits, filename, content, mapping } = attempts[1].body;
  assert.equal(filename, sample.name);
  assert.deepEqual(Buffer.from(content, "base64"), sample.buffer);
  assert.deepEqual(mapping, { 姓名: "name", 学号: "student_id", 角色: "duty" });
  assert.deepEqual(
    { methods, informed, admits },
    { methods: ["student_code"], informed: true, admits: true },
  );
  const table = panel.getByRole("table", { name: "名单明细" });
  await table.getByRole("rowheader", { name: "芦青" }).waitFor();
  assert.equal(await table.getByRole("rowheader").count(), 1);
  assert.match(await table.innerText(), /学号 RQ07/);
  assert.equal(await button(panel, "生成核验码").count(), 0);
}

async function importDraft({ page, sample: fixture }) {
  // 旧版已存的草稿没有名单，必须先补齐核验方式，再由创建者确认发布。
  fixture.event = { ...fixture.event, status: "draft", code: null };
  fixture.overview = overview(true, [], []);
  await manage(page);
  const gap = page.getByRole("link", { name: /先导入有效名单/ });
  await gap.waitFor();
  assert.equal(await button(page, "发布活动").count(), 0);
  await gap.click();
  await importFile(page, fixture);
  await openTab(page, "首页");
  await page.locator("summary").filter({ hasText: "预览入场" }).click();
  const review = page.locator("#event-overview");
  assert.match(await review.innerText(), /超额/);
  assert.match(await review.innerText(), /已移出/);
  await button(page, "发布活动").click();
  assert.equal(releases(fixture), 1);
  await button(page, "确认发布").click();
  const invitation = page.getByRole("dialog", { name: "发邀请" });
  await button(invitation, "海报与二维码").waitFor();
  assert.equal(releases(fixture), 2);
  await button(invitation, "关闭").click();
  await openTab(page, "报名的人");
  await page.locator('a[href="#event-roster"]').click();
  await button(page.locator("#event-roster"), "生成核验码").waitFor();
}

const radio = (scope, label) => scope.getByRole("radio", { name: new RegExp("^" + label) });
const registration = (page) => page.locator("#event-registration");
const admission = (page) => registration(page).locator('a[href="#event-change-join_policy"]');

async function changePolicy(page, dialog, label, policy) {
  await radio(dialog, label).check();
  const saved = page.waitForResponse(
    (r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === "/api" + base,
  );
  await button(dialog, "保存").click();
  const response = await saved;
  assert(response.ok());
  assert.equal((await response.json()).join_policy, policy);
  await dialog.waitFor({ state: "detached" });
  assert.match(await admission(page).innerText(), new RegExp(label));
}

async function settings({ page, sample: fixture }) {
  fixture.event = { ...fixture.event, join_policy: "approval", pending_count: 2 };
  await manage(page, "registration");
  await checkTab(page, "设置");
  const editor = await openEditor(page, "join_policy");
  await editor.getByText(/先处理.*待审核/).waitFor();
  assert(await radio(editor, "只限名单").isDisabled());
  assert.match(await editor.innerText(), /暂停普通报名/);
  assert.match(await editor.innerText(), /超额/);
  fixture.event.pending_count = 0;
  await page.reload();
  fixture.fail.add("PATCH " + base);
  await radio(editor, "只限名单").check();
  await button(editor, "保存").click();
  await failed(editor);
  assert.equal(fixture.event.join_policy, "approval");
  assert.match(await admission(page).innerText(), /我来审核/);
  fixture.fail.clear();
  await changePolicy(page, editor, "只限名单", "roster");
  assert.equal(await page.locator('a[href="#event-change-join_policy"]').count(), 1);
  await registration(page).locator('a[href="#event-roster"]').click();
  const mode = choice(page.locator("#event-roster"), "核验通过后");
  assert(await mode.isDisabled());
  assert(await button(page, "删除名单").isDisabled());
  await openTab(page, "设置");
  await changePolicy(page, await openEditor(page, "join_policy"), "谁都能来", "open");
}

async function purpose({ page, sample: fixture }) {
  await registration(page).locator('a[href="#event-roster"]').click();
  const panel = page.locator("#event-roster");
  const mode = choice(panel, "核验通过后");
  const patch = "PATCH " + roster;
  fixture.fail.add(patch);
  await mode.selectOption("prefill");
  await failed(panel);
  assert.equal(await mode.inputValue(), "admit");
  fixture.fail.clear();
  await mode.selectOption("prefill");
  await panel.getByText(/不.*授予.*职责/).waitFor();
  assert.equal(await mode.inputValue(), "prefill");
  assert.deepEqual(writes(fixture, patch).at(-1).body, { admits: false });
  await openTab(page, "设置");
  const editor = await openEditor(page, "join_policy");
  assert(await radio(editor, "只限名单").isDisabled());
  await editor.getByRole("link", { name: "核对名单" }).click();
  await mode.selectOption("admit");
  await panel.getByText(/超额/).waitFor();
  assert.deepEqual(writes(fixture, patch).at(-1).body, { admits: true });
}

async function restrictions({ page, sample: fixture }) {
  fixture.event = { ...fixture.event, status: "draft", code: null, join_policy: "roster" };
  fixture.overview = overview(true, undefined, []);
  await manage(page);
  await page.getByRole("link", { name: /先导入有效名单/ }).waitFor();
  assert.equal(await button(page, "发布活动").count(), 0);
  fixture.overview = overview();
  fixture.event.is_owner = false;
  await page.reload();
  await page
    .getByText(/需要创建者本人确认/)
    .first()
    .waitFor();
  assert.equal(await button(page, "发布活动").count(), 0);
  const editor = await openEditor(page, "title");
  await editor.getByRole("textbox").fill("河岸创作夜 · 修订");
  await button(editor, "保存").click();
  await editor.waitFor({ state: "detached" });
  await page.locator("#event-top h1").filter({ hasText: "河岸创作夜 · 修订" }).waitFor();
  await openTab(page, "首页");
  await page
    .getByText(/需要创建者本人确认/)
    .first()
    .waitFor();
  assert.equal(await button(page, "发布活动").count(), 0);
  assert.equal(releases(fixture), 2);
}

export const organizers = [creation, importDraft, settings, purpose, restrictions];
