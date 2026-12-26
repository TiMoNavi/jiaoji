// 与 enrollment.mjs 共用独立服务端口和虚构页面数据，两个脚本请分开运行。
// API_ORIGIN 指向本机 16772，app 16773，site 16774。PAGE_TEST_PORT=16773 node apps/app/test/pages/manual-claims.mjs
import assert from "node:assert/strict";
import { once } from "node:events";
import { chromium } from "playwright";
import { setup, finish, origin } from "./backend.mjs";
import {
  invitation,
  inviteApi,
  overview,
  pagePath,
  prefill,
  roster,
} from "./enrollment-backend.mjs";
import {
  applicants,
  attachManualClaims,
  missing,
  waiting,
  personalLink,
  studentCode,
} from "./manual-claims-backend.mjs";

const panel = (page) => page.locator("#event-roster");
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const form = (page) => page.getByRole("dialog", { name: "名单核验" });
const application = (page, index) =>
  panel(page).getByRole("group", { name: new RegExp(applicants[index].reference) });
const sent = (index, decision) => ({
  path: "/api" + roster + "/entries/" + applicants[index].id + "/" + decision,
  verb: "POST",
  body: null,
});

async function legacy({ page, sample }) {
  sample.overview = waiting(true, [missing]);
  await page.goto(origin + pagePath);
  const list = panel(page);
  await list.getByText("徐美禾", { exact: true }).waitFor();
  assert.equal(await button(list, "是本人").count(), 0);
  assert.equal(await button(list, "不是").count(), 0);
  assert.match(await list.innerText(), /缺少申请编号/);
  assert.doesNotMatch(await list.innerText(), /待核对的旧账号/);
  const rowIdOnly = { ...applicants[0], id: missing.id };
  sample.overview = waiting(true, [{ ...missing, name: "舟予", applications: [rowIdOnly] }]);
  await button(list, "刷新名单").click();
  await list.getByText("舟予", { exact: true }).waitFor();
  assert.equal(await button(list, "是本人").count(), 0);
  assert.equal(await button(list, "不是").count(), 0);
  sample.overview = waiting();
  await button(list, "刷新名单").click();
  await application(page, 0).waitFor();
  assert.deepEqual(sample.decisions, []);
}

async function sameName({ page }) {
  const list = panel(page);
  assert.match(await list.innerText(), /待核对 2 份申请/);
  assert.match(await list.innerText(), /当面核对/);
  assert.match(await list.innerText(), /不能.*入场凭据/);
  assert.match(await list.innerText(), /最多.*嘉宾/);
  for (const [index, applicant] of applicants.entries()) {
    const group = application(page, index);
    assert.match(await group.innerText(), /拾舟/);
    const time = group.locator("time");
    assert.equal(await time.getAttribute("datetime"), applicant.submitted_at);
    assert.match(await time.innerText(), index ? /15:11/ : /15:09/);
    assert(await button(group, "是本人").isEnabled());
    assert(await button(group, "不是").isEnabled());
  }
}

async function partial({ page, sample }) {
  const first = application(page, 0);
  const second = application(page, 1);
  sample.failReview = true;
  await button(first, "不是").click();
  await panel(page)
    .getByRole("alert")
    .filter({ hasText: /示例处理失败/ })
    .waitFor();
  assert.deepEqual(sample.decisions, [sent(0, "reject")]);
  assert(await second.isVisible());
  sample.failReview = false;
  sample.hold = Promise.withResolvers();
  try {
    const request = page.waitForRequest(origin + sent(0, "reject").path);
    await button(first, "不是").click();
    await request;
    assert(await button(second, "是本人").isDisabled());
  } finally {
    sample.hold.resolve();
  }
  await first.waitFor({ state: "detached" });
  assert.match(await panel(page).innerText(), /待核对 1 份申请/);
  assert(await second.isVisible());
  assert.deepEqual(sample.decisions, [sent(0, "reject"), sent(0, "reject")]);
}

async function approve({ page, sample }) {
  const list = panel(page);
  sample.fail.add("GET " + roster);
  await button(application(page, 1), "是本人").click();
  await button(list, "重试读取名单").waitFor();
  sample.fail.clear();
  await button(list, "重试读取名单").click();
  await list.getByText(/已认领.*拾舟/).waitFor();
  assert.equal(await button(list, "是本人").count(), 0);
  assert.doesNotMatch(await list.innerText(), /待核对|核对号/);
  assert.match(await list.innerText(), /名单标记“评委”/);
  assert.deepEqual(sample.decisions, [sent(0, "reject"), sent(0, "reject"), sent(1, "approve")]);
}

async function prefillOnly({ page, sample }) {
  sample.overview = waiting(false);
  await page.reload();
  const list = panel(page);
  await application(page, 1).waitFor();
  assert.match(await list.innerText(), /不.*授予.*职责/);
  assert.doesNotMatch(await list.innerText(), /最多.*嘉宾/);
  await button(application(page, 1), "是本人").click();
  await list.getByText(/已认领.*拾舟/).waitFor();
  assert.equal(await button(list, "是本人").count(), 0);
  assert.equal(sample.decisions.length, 4);
  assert.deepEqual(sample.decisions.at(-1), sent(1, "approve"));
}

async function rejectLast({ page, sample }) {
  const row = { ...missing, claimant: null, applications: [applicants[0]] };
  sample.overview = { ...waiting(true, [row]), methods: ["student_code"] };
  sample.hold = null;
  await page.reload();
  await panel(page)
    .getByText(/已关闭.*只用学号/)
    .waitFor();
  assert(await button(application(page, 0), "是本人").isDisabled());
  await button(application(page, 0), "不是").click();
  const list = panel(page);
  await list.getByText(/未认领/).waitFor();
  assert.doesNotMatch(await list.innerText(), /核对号|拾舟|待核对/);
  assert.equal(await button(list, "是本人").count(), 0);
  assert.deepEqual(sample.decisions.at(-1), sent(0, "reject"));
}

async function awaiting(page, id) {
  const reference = applicants[1].reference;
  const dialog = form(page);
  await dialog.getByPlaceholder("学号").fill(id);
  await button(dialog, "核验").click();
  await dialog.getByText(/等待主办方核对/).waitFor();
  const text = await dialog.innerText();
  assert(text.includes(reference));
  assert.doesNotMatch(text.replace(reference, ""), /[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}/);
  assert.match(text, /本人.*当面核对/);
  assert.match(text, /不能.*入场凭据/);
  assert.doesNotMatch(text, /拾舟|芦青|画河道图|已入场|没.*核对上/);
  await button(dialog, "关闭").click();
  return text;
}

async function switchMethod({ page, sample }) {
  sample.overview = { ...waiting(false), methods: ["student_code", "student"] };
  await page.goto(origin + invitation);
  await button(page, "名单核验").click();
  const dialog = form(page);
  await dialog.getByPlaceholder("学号").fill("RQ07");
  await dialog.getByPlaceholder("核验码").fill("WRONG");
  await button(dialog, "核验").click();
  await dialog.getByText(/没有核对上/).waitFor();
  await dialog.getByRole("combobox", { name: "核验方式" }).selectOption("student");
  await dialog.getByText(/人工核对/).waitFor();
  assert.equal(await dialog.getByPlaceholder("核验码").count(), 0);
  assert.equal(await dialog.getByRole("alert").count(), 0);
  assert.doesNotMatch(await dialog.innerText(), /申请已提交|拾舟|芦青/);
  assert.equal(sample.submissions.length, 1);
  await button(dialog, "关闭").click();
}

async function neutral({ page, sample }) {
  sample.submissions = [];
  sample.overview = waiting(false);
  await page.goto(origin + invitation);
  await button(page, "名单核验").click();
  sample.failClaim = true;
  const dialog = form(page);
  await dialog.getByPlaceholder("学号").fill("SE00");
  await button(dialog, "核验").click();
  await dialog.getByRole("alert").waitFor();
  assert.equal(await dialog.getByPlaceholder("学号").inputValue(), "SE00");
  sample.failClaim = false;
  const wrong = await awaiting(page, "SE00");
  await button(page, "名单核验").click();
  const matched = await awaiting(page, "RQ07");
  assert.equal(wrong, matched);
  assert.deepEqual(
    sample.submissions,
    ["SE00", "SE00", "RQ07"].map((student_id) => ({
      invite_code: sample.invite.code,
      method: "student",
      student_id,
    })),
  );
}

async function confirmed({ page, sample }) {
  sample.confirmed = true;
  await button(page, "名单核验").click();
  const dialog = form(page);
  await dialog.getByPlaceholder("学号").fill("RQ07");
  await button(dialog, "核验").click();
  await dialog.getByText(/已核对.*还没报名/).waitFor();
  assert.equal(await dialog.getByLabel("姓名").inputValue(), prefill.name);
  assert.doesNotMatch(await dialog.innerText(), /核对号|已入场/);
  await button(dialog, "关闭").click();
}

async function independentClaim({ page, sample }, method, proof, matches) {
  const query = method === "link" ? "?roster=" + proof.secret : "";
  sample.overview = overview(false, undefined, [method]);
  await page.goto(origin + invitation + query);
  if (method !== "link") await button(page, "名单核验").click();
  const dialog = form(page);
  if (method === "student_code") {
    await dialog.getByPlaceholder("学号").fill(proof.student_id);
    await dialog.getByPlaceholder("核验码").fill(proof.secret);
  }
  await button(dialog, "核验").click();
  if (matches) {
    await dialog.getByText(/已核对.*还没报名/).waitFor();
    assert.equal(await dialog.getByLabel("姓名").inputValue(), prefill.name);
  } else {
    const alert = dialog.getByRole("alert");
    await alert.waitFor();
    assert.match(await alert.innerText(), /没有核对上/);
    const hints = { phone: "手机号", email: "邮箱", student_code: "核验码", link: "个人链接" };
    assert((await alert.innerText()).includes(hints[method]));
    assert.doesNotMatch(await dialog.innerText(), /拾舟|芦青|画河道图|已入场|核对号/);
    assert.equal(await dialog.getByLabel("姓名").count(), 0);
  }
  assert.deepEqual(sample.submissions.at(-1), {
    invite_code: sample.invite.code,
    method,
    ...proof,
  });
  assert.equal(page.url(), origin + invitation);
  await button(dialog, "关闭").click();
}

async function phone(test) {
  await independentClaim(test, "phone", {}, false);
  test.sample.verifiedMethod = "phone";
  await independentClaim(test, "phone", {}, true);
}

async function email(test) {
  await independentClaim(test, "email", {}, false);
  test.sample.verifiedMethod = "email";
  await independentClaim(test, "email", {}, true);
}

async function code(test) {
  const student_id = "RQ07";
  await independentClaim(test, "student_code", { student_id, secret: "WRONG" }, false);
  await independentClaim(test, "student_code", { student_id, secret: studentCode }, true);
}

async function link(test) {
  await independentClaim(test, "link", { secret: "wrong-link" }, false);
  await independentClaim(test, "link", { secret: personalLink }, true);
}

const cases = [
  legacy,
  sameName,
  partial,
  approve,
  prefillOnly,
  rejectLast,
  switchMethod,
  neutral,
  confirmed,
  phone,
  email,
  code,
  link,
];

async function run(browser, width) {
  const test = await setup(browser, { width, height: width === 390 ? 844 : 900 });
  test.sample = await attachManualClaims(test.page);
  const server = await inviteApi(test.sample);
  try {
    for (const check of cases) {
      await check(test);
      assert(
        await test.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      );
      console.info("ok", width, check.name);
    }
  } finally {
    server.close();
    await once(server, "close");
    await finish(test);
  }
}

assert.equal(origin, "http://127.0.0.1:16773", "请先设置 PAGE_TEST_PORT=16773");
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  headless: true,
});
try {
  for (const width of [390, 1440]) await run(browser, width);
} finally {
  await browser.close();
}
