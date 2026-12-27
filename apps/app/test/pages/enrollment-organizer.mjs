import assert from "node:assert/strict";
import { origin } from "./backend.mjs";
import { base, roster, pagePath, overview, sample } from "./enrollment-backend.mjs";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const choice = (scope, name) => scope.getByRole("combobox", { name, exact: true });
const failed = (scope) => scope.getByRole("alert").filter({ hasText: "示例保存失败" }).waitFor();
const writes = (fixture, req) => fixture.sent.filter((entry) => entry.req === req);

async function academyTemplate(form) {
  const policy = choice(form, "报名方式");
  await policy.waitFor();
  assert.deepEqual(await policy.locator("option").allTextContents(), [
    "凭邀请码直接加入",
    "需要我审批",
    "仅限名单上的人",
  ]);
  await form.getByRole("radio", { name: "学院", exact: true }).check();
  assert.equal(await policy.inputValue(), "roster");
  return policy;
}

async function creation({ page, sample: fixture }) {
  fixture.overview = overview(true, [], []);
  await page.goto(origin + "/organizer/new/form");
  const form = page.locator(".ap-form");
  const policy = await academyTemplate(form);
  await page.getByPlaceholder("例如：智能硬件黑客松").fill("河岸创作夜");
  await page.getByPlaceholder("这场活动做什么", { exact: false }).fill("和朋友一起画河道图");
  const times = form.locator('input[type="datetime-local"]');
  await times.first().fill("2031-01-18T08:00");
  await times.last().fill("2031-01-18T18:00");
  await page.getByPlaceholder("例如：杭州 未来科技城").fill("青苇工坊");
  await policy.selectOption("roster");
  assert.equal(await button(form, "发布活动").count(), 0);
  await form.getByText("预览入场", { exact: true }).click();
  assert.match(await form.innerText(), /超额/);
  assert.match(await form.innerText(), /已移出/);
  fixture.fail.add("POST /events");
  await button(form, "保存草稿").click();
  await failed(form);
  assert.equal(await policy.inputValue(), "roster");
  fixture.fail.clear();
  await button(form, "保存草稿").click();
  await page.waitForURL(origin + pagePath);
  const attempts = writes(fixture, "POST /events");
  const { join_policy, location, description, template_id, kind, request_id } =
    attempts.at(-1).body;
  assert.deepEqual([template_id, kind], ["academy", "custom"]);
  assert(request_id && request_id === attempts[0].body.request_id);
  assert.deepEqual(
    [join_policy, location, description],
    ["roster", "青苇工坊", "和朋友一起画河道图"],
  );
  assert.equal(writes(fixture, "POST " + base + "/publish").length, 0);
}

async function importDraft({ page, sample: fixture }) {
  const panel = page.locator("#event-roster");
  await panel.waitFor();
  await page
    .locator(".org-problems")
    .getByText(/先导入有效名单/)
    .waitFor();
  assert.equal(await button(page, "发布活动").count(), 0);
  await panel.locator("input[type=file]").setInputFiles(sample);
  const form = panel.locator("form");
  const method = form.getByRole("checkbox", { name: "学号 + 核验码" });
  await method.check();
  await form.getByRole("checkbox", { name: "手机号" }).uncheck();
  assert(await button(form, "导入").isDisabled());
  assert(await choice(form, "核验通过后").isDisabled());
  await form.getByRole("checkbox", { name: /我已告知/ }).check();
  const submit = "POST " + roster + "/import";
  fixture.fail.add(submit);
  await button(form, "导入").click();
  await failed(panel);
  assert(await method.isChecked());
  fixture.fail.clear();
  await button(form, "导入").click();
  await panel.getByText("新增 1 人", { exact: false }).waitFor();
  const { methods, informed, admits } = writes(fixture, submit).at(-1).body;
  assert.deepEqual(
    { methods, informed, admits },
    { methods: ["student_code"], informed: true, admits: true },
  );
  assert.equal(await button(panel, "生成核验码").count(), 0);
  await button(page, "发布活动").click();
  assert.equal(writes(fixture, "POST " + base + "/publish").length, 0);
  await button(page, "确认发布").click();
  await button(panel, "生成核验码").waitFor();
  assert.equal(writes(fixture, "POST " + base + "/publish").length, 1);
}

async function settings({ page, sample: fixture }) {
  const panel = page.locator("#event-registration");
  const select = choice(panel, "谁能进场");
  const only = select.locator('option[value="roster"]');
  fixture.event = { ...fixture.event, join_policy: "approval", pending_count: 2 };
  await page.goto(origin + pagePath);
  await panel.getByText(/先处理.*待审批/).waitFor();
  assert(await only.isDisabled());
  assert.match(await panel.innerText(), /暂停普通报名/);
  assert.match(await panel.innerText(), /超额/);
  fixture.event.pending_count = 0;
  await page.reload();
  fixture.fail.add("PATCH " + base);
  await select.selectOption("roster");
  await failed(panel);
  assert.equal(await select.inputValue(), "approval");
  fixture.fail.clear();
  await changePolicy(page, select, "roster");
  assert.equal(await select.inputValue(), "roster");
  await button(page.locator("#event-edit"), "修改资料").click();
  assert.equal(await choice(page, "报名方式").inputValue(), "roster");
  const mode = choice(page.locator("#event-roster"), "核验通过后");
  assert(await mode.isDisabled());
  assert(await button(page, "删除名单").isDisabled());
  await changePolicy(page, select, "open");
}

async function changePolicy(page, select, policy) {
  const saved = page.waitForResponse(
    (r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === "/api" + base,
  );
  await select.selectOption(policy);
  const response = await saved;
  assert(response.ok());
  assert.equal((await response.json()).join_policy, policy);
  await page.waitForFunction(
    (value) => document.querySelector("#event-registration select")?.value === value,
    policy,
  );
}

async function purpose({ page, sample: fixture }) {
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
  for (const name of ["报名方式", "谁能进场"]) {
    assert(await choice(page, name).locator('option[value="roster"]').isDisabled());
  }
  await mode.selectOption("admit");
  await panel.getByText(/超额/).waitFor();
  assert.deepEqual(writes(fixture, patch).at(-1).body, { admits: true });
}

async function restrictions({ page, sample: fixture }) {
  const form = page.locator(".ap-form");
  fixture.event = { ...fixture.event, status: "draft", code: null, join_policy: "roster" };
  fixture.overview = overview(true, undefined, []);
  await page.goto(origin + pagePath);
  await page
    .locator(".org-problems")
    .getByText(/先导入有效名单/)
    .waitFor();
  assert.equal(await button(page, "发布活动").count(), 0);
  fixture.overview = overview();
  fixture.event.is_owner = false;
  await page.reload();
  await page
    .getByText(/需要创建者本人确认/)
    .first()
    .waitFor();
  assert.equal(await button(page, "发布活动").count(), 0);
  await button(page.locator("#event-edit"), "修改资料").click();
  await button(page, "保存草稿").click();
  await page.getByRole("link", { name: "资料已保存，返回总览核对" }).waitFor();
  assert.equal(await form.count(), 1);
  assert.equal(writes(fixture, "POST " + base + "/publish").length, 1);
}

export const organizers = [creation, importDraft, settings, purpose, restrictions];
