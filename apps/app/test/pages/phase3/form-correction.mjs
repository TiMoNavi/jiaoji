// node --import tsx apps/app/test/pages/phase3/form-correction.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import {
  RegistrationDraftInput,
  RegistrationForm,
  RegistrationMine,
  RegistrationSubmitInput,
} from "@jiaoji/schema";
import { openFixtures, origin } from "./backend.mjs";
import { outputFolder, shot, viewports, withReview } from "./capture.mjs";
import { eligibility, sample } from "./entrance-fixture.mjs";
import { eventFor } from "./events.mjs";
import { enrollmentSteps } from "./enrollment-screen.mjs";

const label = "你想在现场分享什么";
const original = "展示一套硬件原型";
const revised = "用传感器测量纸桥的承重";
const previous = "55555555-1111-4111-8111-111111111112";
const answers = (value) => [{ question_id: "idea", value }];
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const field = (scope) => scope.getByRole("textbox", { name: label });

export function formCase(event, correction) {
  const test = sample(event);
  const path = "/api/invites/" + event.member.code;
  const id = event.home.event_id;
  if (correction) eligibility(test, "left");
  else test.member[path] = { ...event.member, join_policy: "roster" };
  const form = RegistrationForm.parse({
    event_id: id,
    version: 2,
    enabled: true,
    questions: [{ id: "idea", label, kind: "short_text", active: true, required: correction }],
  });
  return {
    test,
    form,
    mine: "/api/events/" + id + "/roster/form/mine",
    joinPath: path + "/join",
    correction,
    sheet: correction ? { status: "submitted", answers: answers(original) } : null,
    drafts: 0,
    submissions: 0,
    joins: 0,
  };
}

function read(state) {
  const { form, sheet, correction, submissions } = state;
  const submitted = sheet?.status === "submitted";
  return RegistrationMine.parse({
    enabled: true,
    complete: submitted || !correction,
    form,
    sheet,
    submitted_versions: submitted ? [form.version] : [],
    prefill: [],
    ...(correction && !submissions && { correction_of: previous }),
  });
}

function write(state, path, request) {
  if (path === state.joinPath) {
    assert(state.correction);
    assert.equal(request.method(), "POST");
    assert.equal(state.submissions, 1);
    assert.equal(++state.joins, 1);
    eligibility(state.test, "pending");
    return { state: "pending" };
  }
  if (path === state.mine + "/draft") {
    assert(!state.correction);
    assert.equal(request.method(), "PUT");
    const value = RegistrationDraftInput.parse(request.postDataJSON());
    assert.equal(value.version, state.form.version);
    state.drafts++;
    state.sheet = { status: "draft", answers: value.answers };
    return { status: "draft" };
  }
  assert.equal(path, state.mine + "/submit");
  assert.equal(request.method(), "POST");
  const value = RegistrationSubmitInput.parse(request.postDataJSON());
  assert.equal(value.version, state.form.version);
  assert.equal(value.correction_of, state.correction ? previous : undefined);
  assert.notEqual(value.submission_id, previous);
  assert.deepEqual(value.answers, answers(revised));
  assert.equal(++state.submissions, 1);
  state.sheet = { status: "submitted", answers: value.answers };
  return { replayed: false };
}

async function requests(state, route) {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  if (path.startsWith(state.mine)) {
    const code = state.correction ? state.test.event.member.code : undefined;
    assert.equal(request.headers()["x-invite-code"], code);
    if (path === state.mine && request.method() === "GET")
      return route.fulfill({ json: read(state) });
  }
  if (path === state.joinPath || path.startsWith(state.mine + "/"))
    return route.fulfill({ json: write(state, path, request) });
  assert.equal(request.method(), "GET");
  return route.fallback();
}

async function supplement(page, state, capture) {
  const step = enrollmentSteps(page, capture);
  await button(page, "我的报名").click();
  await button(page, "补填报名题").click();
  await field(page).fill(revised);
  await step("optional-edit", "下一步", "保存并退出");
  await button(page, "保存并退出").click();
  await page.getByText(/草稿，只有你能看到/).waitFor();
  assert.equal(state.drafts, 1);
  assert.equal(state.submissions, 0);
  await capture("optional-draft");
  await button(page.locator(".en-record-actions"), "关闭").click();
  await button(page, "我的报名").click();
  await button(page, "继续填写").click();
  await page.getByRole("heading", { name: "看一眼，没问题就提交" }).waitFor();
  await page.getByText(revised, { exact: true }).waitFor();
  assert.equal(await field(page).count(), 0);
  await step("optional-review", "提交答卷");
  await button(page, "提交答卷").click();
  await page.locator(".en-sheet").getByText(revised, { exact: true }).waitFor();
  assert.equal(state.joins, 0);
  assert.equal(state.drafts, 1);
  assert.equal(state.submissions, 1);
  assert.equal(await field(page).count(), 0);
  assert.equal(await button(page, "继续填写").count(), 0);
  await capture("optional-submitted");
}

async function reapply(page, state, capture) {
  const step = enrollmentSteps(page, capture);
  await button(page, "申请参加").click();
  const dialog = page.getByRole("dialog", { name: "报名参加" });
  await button(dialog, "修改答卷").click();
  assert.equal(await field(dialog).inputValue(), original);
  await field(dialog).fill(revised);
  await step(null, "下一步", "取消修改");
  await button(dialog, "取消修改").click();
  await dialog.getByText(original, { exact: true }).waitFor();
  assert.equal(state.submissions, 0);
  await step(null, "申请参加", null);
  await capture("reapply");
  await button(dialog, "修改答卷").click();
  await field(dialog).fill(revised);
  await step(null, "下一步", "取消修改");
  await capture("correct");
  await button(dialog, "下一步").click();
  await dialog.getByText(revised, { exact: true }).waitFor();
  await step("correct-review", "提交补正并重新申请", "取消修改");
  await button(dialog, "提交补正并重新申请").click();
  const pending = page.getByRole("dialog", { name: "申请已提交" });
  await button(pending, "撤回申请").waitFor();
  await pending.getByText(revised, { exact: true }).waitFor();
  await step(null, "刷新进度", null);
  assert.equal(state.drafts, 0);
  assert.equal(state.submissions, 1);
  assert.equal(state.joins, 1);
  assert.equal(await button(pending, "修改答卷").count(), 0);
  await capture("pending");
  if (page.viewportSize().width === 390) await updatedForm(page, state, step);
}

async function updatedForm(page, state, step) {
  await button(page.getByRole("dialog"), "关闭").click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  // 审批期间主办方发布新版本，参加者即使不补题也必须能撤回。
  state.form = RegistrationForm.parse({
    ...state.form,
    version: state.form.version + 1,
    questions: [
      ...state.form.questions,
      { ...state.form.questions[0], id: "extra", label: "会带电脑吗" },
    ],
  });
  state.sheet = null;
  await button(page, "待审核 · 查看申请").click();
  const dialog = page.getByRole("dialog", { name: "报名进度" });
  await button(dialog, "刷新进度").waitFor();
  await button(dialog, "补填报名题").waitFor();
  await step("pending-updated", "刷新进度", null);
  await button(dialog, "撤回申请").click();
  await button(dialog, "确认撤回申请").waitFor();
  await step("pending-withdraw", "刷新进度", null);
  await button(dialog, "取消").click();
  await button(dialog, "补填报名题").click();
  await step("pending-fill", "开始");
  await button(dialog, "关闭").click();
  await button(dialog, "撤回申请").waitFor();
  assert.deepEqual([state.drafts, state.submissions, state.joins], [0, 1, 1]);
}

export async function verifyForm(page, state, capture) {
  const failures = [];
  await page.route(origin + "/api/**", async (route) => {
    try {
      await requests(state, route);
    } catch (error) {
      failures.push(error);
      await route.abort();
    }
  });
  try {
    await page.goto(origin + state.test.event.route);
    await (state.correction ? reapply : supplement)(page, state, capture);
    assert.deepEqual(failures, []);
  } catch (error) {
    throw failures[0] ?? error;
  }
}

export async function reviewFormCorrection(browser, fixtures, viewport, folder) {
  const images = [];
  for (const correction of [false, true]) {
    const state = formCase(await eventFor(0), correction);
    fixtures.use(state.test);
    await withReview(browser, viewport, state.test, true, async (page) => {
      const capture = async (name) => images.push(await shot(page, folder, "form-" + name));
      await verifyForm(page, state, capture);
    });
  }
  return { source: "本机产品页、虚构活动与模拟报名接口", viewport, images };
}

async function run() {
  const [directory, width = "both"] = process.argv.slice(2);
  assert(["390", "1440", "both"].includes(width));
  const folder = await outputFolder(directory);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of viewports) {
        if (width !== "both" && width !== String(viewport.width)) continue;
        const result = await reviewFormCorrection(browser, fixtures, viewport, folder);
        await writeFile(
          join(folder, "form-" + viewport.width + ".json"),
          JSON.stringify(result, null, 2) + "\n",
        );
        console.info("报名记录补答与未通过后再申请", viewport.width, result.images.length);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run();
