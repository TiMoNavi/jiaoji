// node --import tsx apps/app/test/pages/phase3/admission.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import {
  RegistrationFormChange,
  RegistrationForm,
  RegistrationDraftInput,
  RegistrationSubmitInput,
} from "@jiaoji/schema";
import { examples, members, owned } from "../fixtures.mjs";
import { managementCase } from "./management-fixtures.mjs";
import { configureMappings } from "./admission-steps.mjs";
import { eventFor } from "./events.mjs";
import { fixtureFor, openFixtures, origin } from "./backend.mjs";
import { outputFolder, reviewPage, shot, viewports } from "./capture.mjs";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const select = (scope, name) => scope.getByRole("checkbox", { name, exact: true }).check();
const guest = "小湖";
const text = "核对参赛名单上的姓名";
const single = "希望参加哪一场";
const several = "会哪些技能";

async function setup(event) {
  const test = fixtureFor(event);
  const { visitor, home } = event;
  const base = "/api/events/" + home.event_id;
  const path = "/api/invites/" + visitor.code;
  const question = base + "/roster/form";
  const state = {
    base,
    path,
    question,
    mine: question + "/mine",
    code: visitor.code,
    id: home.event_id,
    test,
    claims: 0,
    joins: 0,
  };
  const board = await managementCase("hackathon");
  assert.equal(board.base, base);
  Object.assign(test.member, {
    [base + "/setup"]: board.setup,
    [base + "/phases"]: board.plan,
    [board.helper]: board.settings,
    [base + "/activities"]: board.test.member[base + "/activities"],
  });
  return serve(state, visitor);
}

function serve(state, visitor) {
  const { base, path, test } = state;
  const organizer = {
    ...owned,
    id: state.id,
    status: "draft",
    code: null,
    info: visitor.info,
    settings: visitor.settings,
  };
  for (const [key, item] of Object.entries(examples())) test.member["/api" + key] ??= item;
  Object.assign(test.member, {
    [base]: organizer,
    [base + "/members"]: { items: [{ ...members[0], display_name: guest }] },
    [base + "/roster"]: {
      admits: true,
      entries: [],
      methods: ["email"],
      total: 0,
      claimed: 0,
      awaiting: 0,
    },
    [path]: visitor,
    [path + "/people"]: { visibility: "members", visible: false, items: [], total: 0 },
    "/api/roster/lookup": {
      event_id: state.id,
      methods: ["email"],
      admits: true,
      title: visitor.info.title,
    },
  });
  return state;
}

function formApi(state, path, method, body) {
  if (path === state.question && method === "GET") return { form: state.form ?? null };
  if (path === state.question && method === "PUT") {
    const change = RegistrationFormChange.parse(body);
    assert.equal(change.version, state.form?.version ?? 0);
    state.form = RegistrationForm.parse({
      ...change,
      event_id: state.id,
      version: change.version + 1,
    });
    return { form: state.form };
  }
  if (method === "GET" && path === state.question + "/answers") {
    return {
      form: state.form,
      items: [{ user_id: members[0].user_id, answers: state.sheet.answers }],
    };
  }
}

function answerApi(state, path, method, body) {
  const { form, sheet, claims } = state;
  if (path === state.mine + "/reusable" && method === "GET") {
    return { user_id: state.test.member["/api/account/me"].id, current: {}, previous: {} };
  }
  if (path === state.mine && method === "GET") {
    const done = sheet?.status === "submitted";
    const prefill = claims ? [{ question_id: form.questions[0].id, value: guest }] : [];
    return {
      enabled: true,
      complete: done,
      form,
      sheet: sheet ?? null,
      submitted_versions: done ? [1] : [],
      prefill,
    };
  }
  if (path === state.mine + "/draft" && method === "PUT") {
    const value = RegistrationDraftInput.parse(body);
    assert.equal(value.version, form.version);
    state.sheet = { status: "draft", answers: value.answers };
    return { status: "draft" };
  }
  if (path === state.mine + "/submit" && method === "POST") {
    const value = RegistrationSubmitInput.parse(body);
    const [name, slot, topics] = form.questions;
    assert.equal(value.version, form.version);
    assert.equal(value.confirm_prefill, claims > 0);
    assert.deepEqual(value.answers, [
      { question_id: name.id, value: guest },
      { question_id: slot.id, value: slot.options[0].id },
      { question_id: topics.id, value: topics.options.map((option) => option.id) },
    ]);
    state.sheet = { status: "submitted", answers: value.answers };
    return { replayed: false };
  }
}

function admission(state, path, method, body) {
  if (method === "POST" && path === state.path + "/join") {
    assert.equal(state.sheet?.status, "submitted");
    state.joins++;
    return { state: "pending" };
  }
  if (method === "POST" && path === "/api/roster/claim") {
    assert.deepEqual(body, { method: "email", invite_code: state.code });
    state.claims++;
    if (!state.sheet)
      return {
        error: {
          code: "conflict",
          message: "已核对，请补交报名题",
          details: { registration_required: true },
        },
      };
    assert.equal(state.sheet.status, "submitted");
    state.test.member[state.path] = state.test.event.member;
    return { state: "claimed", admitted: true, event_id: state.id, prefill: null };
  }
}

async function routeApi(state, route) {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  const method = request.method();
  const body = request.postData() ? request.postDataJSON() : undefined;
  if (path.startsWith(state.mine)) assert.equal(request.headers()["x-invite-code"], state.code);
  const response =
    formApi(state, path, method, body) ??
    answerApi(state, path, method, body) ??
    admission(state, path, method, body);
  if (response) return route.fulfill({ status: response.error ? 409 : 200, json: response });
  return route.fallback();
}

async function review(browser, viewport, state, run) {
  const { page, errors } = await reviewPage(browser, viewport, {
    signed: true,
    when: state.test.event.home.as_of,
  });
  const start = state.test.requests.length;
  const previous = state.claims;
  const assertions = [];
  try {
    await page.route(origin + "/api/**", async (route) => {
      try {
        await routeApi(state, route);
      } catch (error) {
        assertions.push(error);
        await route.abort();
      }
    });
    await run(page);
    const calls = state.test.requests.slice(start);
    assert.deepEqual(
      calls.filter((row) => row.status >= 400),
      [],
    );
    // 名单核验缺答卷时预期一次 HTTP 409。仅接受这次响应触发的浏览器资源提示。
    const expected = errors.filter(
      (item) => item.startsWith("控制台错误 Failed to load resource:") && /\b409\b/.test(item),
    );
    assert(expected.length <= (state.claims > previous ? 1 : 0));
    assert.deepEqual(
      errors.filter((item) => !expected.includes(item)),
      [],
    );
  } catch (error) {
    throw assertions[0] ?? error;
  } finally {
    await page.close();
  }
  if (assertions.length) throw assertions[0];
}

async function picture(page, folder, images, name, scope) {
  await scope.scrollIntoViewIfNeeded();
  const width = await scope.evaluate((node) => node.scrollWidth - node.clientWidth);
  assert(width <= 1, "报名内容横向溢出");
  images.push(await shot(page, folder, "admission-" + name));
}
async function setQuestion(panel, index, title, options) {
  const question = panel.getByRole("region", { name: "第 " + index + " 题", exact: true });
  await question.getByPlaceholder("输入问题").fill(title);
  await select(question, "必答");
  if (options) {
    for (const [i, item] of options.entries()) {
      await question.getByPlaceholder("选项 " + (i + 1)).fill(item);
    }
  } else await question.getByRole("combobox", { name: "提供名单建议" }).selectOption("name");
}

async function manage(page, state, folder, images) {
  await page.goto(origin + "/organizer/" + state.id + "#event-questions");
  const panel = page.locator("#event-questions");
  await button(panel, "设置报名题").click();
  await select(panel, "启用报名题");
  await button(panel, "添加短文本").click();
  await setQuestion(panel, 1, text);
  await button(panel, "添加单选").click();
  await setQuestion(panel, 2, single, ["上午", "下午"]);
  await button(panel, "添加多选").click();
  await setQuestion(panel, 3, several, ["地图绘制", "街区走访"]);
  await configureMappings(panel);
  await picture(page, folder, images, "questions", panel);
  await button(panel, "保存报名题").click();
  await panel.getByText("第 1 版已保存。").waitFor();
  assert.deepEqual(
    state.form.questions.map((q) => q.kind),
    ["short_text", "single_choice", "multiple_choice", "short_text"],
  );
  assert(
    state.form.enabled && state.form.questions.slice(0, 3).every((q) => q.required && q.active),
  );
}

async function fill(dialog, verified) {
  if (verified) {
    await button(dialog, "开始").click();
    const name = dialog.getByRole("textbox", { name: text });
    assert.equal(await name.inputValue(), "");
    await button(dialog, "使用名单建议「" + guest + "」").click();
    await button(dialog, "下一步").click();
  }
  await dialog.getByRole("radio", { name: "上午" }).check();
  await button(dialog, "下一步").click();
  await select(dialog, "地图绘制");
  await select(dialog, "街区走访");
  await button(dialog, "下一步").click();
  await dialog.getByText(/发送活动回执/).waitFor();
  await button(dialog, "跳过这题").click();
  if (verified) await select(dialog, "我已经核对，确认沿用名单建议");
}

async function apply(page, state, folder, images) {
  await page.goto(origin + state.test.event.route);
  await button(page, "立即报名").click();
  const dialog = page.getByRole("dialog", { name: "报名参加" });
  await button(dialog, "开始").click();
  await dialog.getByRole("textbox", { name: text }).fill(guest);
  await button(dialog, "存草稿").click();
  await dialog.getByText(/已保存草稿/).waitFor();
  await button(dialog, "关闭").click();
  await button(page, "立即报名").click();
  await dialog.getByRole("radio", { name: "上午" }).waitFor();
  await button(dialog, "返回").click();
  assert.equal(await dialog.getByRole("textbox", { name: text }).inputValue(), guest);
  await button(dialog, "下一步").click();
  await fill(dialog, false);
  await picture(page, folder, images, "answers", dialog);
  await button(dialog, "提交报名").click();
  await page.getByRole("dialog", { name: "申请已提交" }).waitFor();
  assert.equal(state.joins, 1);
  await button(page, "我的答卷与撤回申请").click();
  await dialogFor(page, "申请已提交").getByText("地图绘制、街区走访").waitFor();
  await picture(page, folder, images, "pending", dialogFor(page, "申请已提交"));
}

const dialogFor = (page, name) => page.getByRole("dialog", { name });

async function responses(page, state, folder, images) {
  await page.goto(origin + "/organizer/" + state.id + "#event-questions");
  await button(page.locator("#event-questions"), "查看答卷").click();
  const answers = dialogFor(page, "报名答卷");
  await answers.locator("summary").filter({ hasText: guest }).click();
  await answers.getByText("地图绘制、街区走访").waitFor();
  await picture(page, folder, images, "submitted", answers);
  await button(answers, "关闭").click();
}

async function verify(page, state, folder, images) {
  state.sheet = null;
  state.test.member[state.path] = {
    ...state.test.event.visitor,
    join_policy: "roster",
    full: true,
    registration: "paused",
  };
  await page.goto(origin + state.test.event.route);
  await button(page, "名单核验").click();
  const dialog = dialogFor(page, "名单核验");
  await button(dialog, "核验").click();
  await dialog.getByText(/身份已核验/).waitFor();
  await fill(dialog, true);
  await picture(page, folder, images, "verified", dialog);
  await button(dialog, "提交答卷并确认入场").click();
  await dialog.getByText("已入场。").waitFor();
  assert.equal(state.claims, 2);
  assert.equal(state.joins, 1);
  await button(dialog, "进入活动").click();
  await page.locator('.mh[data-event-id="' + state.id + '"]').waitFor();
}

export async function reviewAdmission(browser, fixtures, viewport, folder) {
  const state = await setup(await eventFor(0));
  fixtures.use(state.test);
  const images = [];
  for (const step of [manage, apply, responses, verify]) {
    await review(browser, viewport, state, (page) => step(page, state, folder, images));
  }
  assert(state.test.requests.some((row) => row.path === state.path && row.signed));
  return {
    source: "本机产品页面、虚构活动、模拟答卷与核验，未连接真实服务或模型",
    viewport,
    images,
    joins: state.joins,
    claims: state.claims,
  };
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
        const result = await reviewAdmission(browser, fixtures, viewport, folder);
        await writeFile(
          join(folder, "admission-" + viewport.width + ".json"),
          JSON.stringify(result, null, 2) + "\n",
        );
        console.info("报名、答卷与名单核验", viewport.width, result.images.length);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run();
