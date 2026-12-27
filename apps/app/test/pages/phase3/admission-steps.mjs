// node --import tsx apps/app/test/pages/phase3/admission-steps.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import {
  CreateEventNeed,
  EventNeed,
  RegistrationForm,
  RegistrationDraftInput,
  RegistrationSubmitInput,
  RegistrationReusable,
  RegistrationMine,
  RegistrationProfileFields,
} from "@jiaoji/schema";
import { openFixtures, origin } from "./backend.mjs";
import { outputFolder, shot, viewports, withReview } from "./capture.mjs";
import { sample } from "./entrance-fixture.mjs";
import { eventFor } from "./events.mjs";

const account = "/api/account/me";
const placeholder = "fiction@example.invalid";
const contactId = "44444444-4444-4444-8444-444444444444";
const hunt = "熟悉测量纸桥承重的人";
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const choose = (scope, role, name) => scope.getByRole(role, { name, exact: true }).check();
const read = (scope, name) => scope.getByText(name, { exact: true }).waitFor();
const clicked = (scope, name) => button(scope, name).click();

export async function configureMappings(panel) {
  const question = (index) =>
    panel.getByRole("region", { name: "第 " + index + " 题", exact: true });
  const target = (index) => question(index).getByRole("combobox", { name: "这题对应的资料" });
  await target(3).selectOption("skills");
  await button(panel, "添加短文本").click();
  await question(4).getByPlaceholder("输入问题").fill("需要活动回执请填写邮箱");
  await target(4).selectOption("contact");
  const purpose = question(4).getByPlaceholder(/活动前发送/);
  assert(await purpose.evaluate((input) => input.required));
  await purpose.fill("发送活动回执");
}

function eventQuestions(second, options) {
  function privateChoice(id, label, values) {
    return { id, label, kind: "single_choice", required: true, options: options(values) };
  }
  if (second)
    return [
      privateChoice("laptop", "会带电脑来吗？", ["带", "不带"]),
      {
        id: "email",
        label: "联系方式（可选）",
        kind: "short_text",
        target: "contact",
        contact_purpose: "寄送工作坊手册",
      },
    ];
  return [
    privateChoice("day", "哪天能到场？", ["两天都在", "只有第一天"]),
    privateChoice("size", "T 恤穿什么码？", ["S", "M", "L"]),
  ];
}

function questions(second) {
  const options = (labels) =>
    labels.map((label, index) => ({ id: (second ? "b" : "a") + index, label }));
  const first = {
    id: "role",
    label: "你现在是做什么的？",
    kind: "single_choice",
    required: true,
    target: "role",
    options: options(["在校学生", "设计师", "研究员"]),
  };
  const next = {
    id: "skills",
    label: "你会什么？",
    kind: "multiple_choice",
    required: true,
    target: "skills",
    options: options(["嵌入式", "电路", "结构设计", "3D 打印"]),
  };
  return [first, next, ...eventQuestions(second, options)];
}

export async function admissionCase(second, previous = {}) {
  const event = await eventFor(0, second);
  const test = sample(event);
  const { home, visitor } = event;
  const path = "/api/invites/" + visitor.code;
  const mine = "/api/events/" + home.event_id + "/roster/form/mine";
  const needs = "/api/match/events/" + home.event_id + "/needs";
  test.member[path] = { ...visitor, join_policy: "open", full: false, registration: "open" };
  test.member["/api/me/contacts"] = {
    items: [{ id: contactId, kind: "email", value: placeholder, audience: "connected" }],
  };
  const form = RegistrationForm.parse({
    event_id: home.event_id,
    enabled: true,
    version: 1,
    questions: questions(second),
  });
  const user_id = test.member[account].id;
  const reusable = RegistrationReusable.parse({ user_id, current: {}, previous });
  const state = { joins: 0, submits: 0, drafts: 0, need: null, sheet: null };
  return { test, path, mine, needs, form, reusable, second, ...state };
}

function carryForward(state) {
  assert.equal(state.joins, 1);
  assert.equal(state.sheet?.status, "submitted");
  const [role, skills] = state.form.questions;
  const byId = (id) => state.sheet.answers.find((item) => item.question_id === id).value;
  const result = RegistrationProfileFields.parse({
    role: role.options.find((option) => option.id === byId(role.id)).label,
    skills: skills.options
      .filter((option) => byId(skills.id).includes(option.id))
      .map((option) => option.label),
  });
  assert.deepEqual(result, { role: "在校学生", skills: ["嵌入式", "3D 打印"] });
  return result;
}

function writeAnswers(state, request, path) {
  const draft = path === state.mine + "/draft";
  const body = request.postDataJSON();
  assert(!JSON.stringify(body).includes(placeholder), "未确认的联系方式进入了答卷");
  assert(!JSON.stringify(body).includes(hunt), "本场需要进入了答卷");
  if (draft) {
    assert.equal(request.method(), "PUT");
    const { answers } = RegistrationDraftInput.parse(body);
    state.drafts++;
    state.sheet = { status: "draft", answers };
    return { status: "draft" };
  }
  assert.equal(path, state.mine + "/submit");
  assert.equal(request.method(), "POST");
  const { answers, confirm_prefill } = RegistrationSubmitInput.parse(body);
  assert(!confirm_prefill);
  assert.equal(++state.submits, 1);
  const expected = state.second
    ? { role: "b1", skills: ["b0", "b3"], laptop: "b0" }
    : { role: "a0", skills: ["a0", "a3"], day: "a0", size: "a1" };
  assert.deepEqual(
    Object.fromEntries(answers.map((item) => [item.question_id, item.value])),
    expected,
  );
  state.sheet = { status: "submitted", answers };
  return { replayed: false };
}

function readAnswers({ form, sheet }) {
  const done = sheet?.status === "submitted";
  return RegistrationMine.parse({
    enabled: true,
    complete: done,
    form,
    sheet,
    submitted_versions: done ? [1] : [],
    prefill: [],
  });
}

function interest(state, request) {
  assert.equal(state.joins, 1);
  assert.equal(state.second, true);
  if (request.method() === "GET")
    return { writable: true, default_visibility: "members", items: [] };
  assert.equal(request.method(), "POST");
  const need = CreateEventNeed.parse(request.postDataJSON());
  assert.equal(need.text, hunt);
  assert.equal(need.visibility, "recommendation_only");
  assert.equal(state.need, null);
  state.need = EventNeed.parse({
    text: hunt,
    id: contactId,
    version: 1,
    status: "active",
    category: null,
    visibility: need.visibility,
    expires_at: null,
  });
  return state.need;
}

export function admissionReply(state, request) {
  const path = new URL(request.url()).pathname;
  if (path.startsWith(state.mine)) {
    assert.equal(request.headers()["x-invite-code"], state.test.event.visitor.code);
    if (path === state.mine + "/reusable") return state.reusable;
    if (path === state.mine) return readAnswers(state);
    return writeAnswers(state, request, path);
  }
  if (path === state.path + "/join") {
    assert.equal(request.method(), "POST");
    assert.equal(state.submits, 1);
    assert.equal(++state.joins, 1);
    state.test.member[state.path] = state.test.event.member;
    return { state: "active" };
  }
  if (path === state.needs) return interest(state, request);
  assert.equal(request.method(), "GET");
}

async function firstEvent(dialog, picture) {
  await read(dialog, "主办方想问你 4 件事");
  await picture("start");
  await clicked(dialog, "开始");
  assert(await button(dialog, "下一步").isDisabled());
  await choose(dialog, "radio", "在校学生");
  await clicked(dialog, "下一步");
  await choose(dialog, "checkbox", "嵌入式");
  await choose(dialog, "checkbox", "3D 打印");
  await picture("skills");
  await clicked(dialog, "返回");
  assert(await dialog.getByRole("radio", { name: "在校学生" }).isChecked());
  await clicked(dialog, "下一步");
  assert(await dialog.getByRole("checkbox", { name: "3D 打印" }).isChecked());
  await clicked(dialog, "下一步");
  await choose(dialog, "radio", "两天都在");
  await picture("private");
  await clicked(dialog, "下一步");
  await choose(dialog, "radio", "M");
  await clicked(dialog, "下一步");
  await read(dialog, "看一眼，没问题就提交");
  await picture("review");
  await clicked(dialog, "提交报名");
}

async function secondEvent(dialog, picture) {
  await read(dialog, "这次只问你 2 件事");
  await read(dialog, "在校学生");
  await read(dialog, "嵌入式、3D 打印");
  await picture("again");
  await clicked(dialog, "改身份");
  await choose(dialog, "radio", "设计师");
  await clicked(dialog, "改好了");
  await read(dialog, "设计师");
  await clicked(dialog, "都对，继续");
  await choose(dialog, "radio", "带");
  await clicked(dialog, "下一步");
  const contact = dialog.getByRole("textbox", { name: "联系方式（可选）" });
  assert.equal(await contact.inputValue(), "");
  await dialog.getByText(/寄送工作坊手册/).waitFor();
  await picture("purpose");
  await clicked(dialog, "跳过这题");
  await read(dialog, "看一眼，没问题就提交");
  await clicked(dialog, "提交报名");
}

async function admission(page, state, capture) {
  const dialog = page.getByRole("dialog", { name: "报名参加" });
  await page.goto(origin + state.test.event.route);
  await clicked(page, "立即报名");
  await (state.second ? secondEvent : firstEvent)(dialog, capture);
  if (state.second) {
    const follow = page.getByRole("dialog", { name: "报名成功" });
    await follow.getByRole("textbox").fill(hunt);
    await choose(follow, "radio", "只给推荐用");
    await capture("need");
    await clicked(follow, "保存本场需要");
  }
  await page.locator('.mh[data-event-id="' + state.form.event_id + '"]').waitFor();
  assert.equal(state.joins, 1);
  assert.equal(state.submits, 1);
  assert(state.drafts > 0);
  assert.equal(!!state.need, state.second);
}

async function exercise(page, state, folder, images) {
  let failure;
  await page.route(origin + "/api/**", async (route) => {
    try {
      const json = admissionReply(state, route.request());
      if (json) return route.fulfill({ json });
      return route.fallback();
    } catch (error) {
      failure ??= error;
      return route.abort();
    }
  });
  async function capture(name) {
    const dialog = page.getByRole("dialog");
    assert(!(await dialog.innerText()).includes(placeholder));
    assert(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
    images.push(await shot(page, folder, "admission-steps-" + name));
  }
  try {
    await admission(page, state, capture);
    if (failure) throw failure;
  } catch (error) {
    throw failure ?? error;
  }
}

export async function reviewAdmissionSteps(browser, fixtures, viewport, folder) {
  const images = [];
  const first = await admissionCase(false);
  for (const second of [false, true]) {
    const state = second ? await admissionCase(true, carryForward(first)) : first;
    if (second) assert.notEqual(state.form.event_id, first.form.event_id);
    fixtures.use(state.test);
    await withReview(browser, viewport, state.test, true, (page) =>
      exercise(page, state, folder, images),
    );
  }
  return { source: "实际报名组件，虚构两场活动，响应由本机模拟。", viewport, images };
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
        if (width !== "both" && String(viewport.width) !== width) continue;
        const result = await reviewAdmissionSteps(browser, fixtures, viewport, folder);
        await writeFile(
          join(folder, "admission-steps-" + viewport.width + ".json"),
          JSON.stringify(result, null, 2) + "\n",
        );
        console.info("首次和再次报名", viewport.width, result.images.length);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run();
