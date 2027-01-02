// node --import tsx apps/app/test/pages/phase3/create.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { creationGroups } from "@jiaoji/schema";
import {
  button,
  choose,
  field,
  invitationReady,
  preview,
  schedule,
  step,
} from "../creation-flow.mjs";
import { emptyRoster, publish, reserve } from "../creation-receipt.mjs";
import { fixtureFor, openFixtures, origin } from "./backend.mjs";
import { outputFolder, sequence, shot, viewports, withReview } from "./capture.mjs";
import { eventFor } from "./events.mjs";

const [directory, width = "both"] = process.argv.slice(2);
assert(["390", "1440", "both"].includes(width));
const folder = await outputFolder(directory);
const draftId = "d6ec5d7e-3b9f-4656-8280-49d4614453ff";
const destination = origin + "/organizer/" + draftId;
const title = "河岸创作夜";
const choices = [
  ["课程培训", "只限名单", ["日程、签到"]],
  ["会议论坛", "我来审核", ["日程 → 分场签到", "日程、签到"]],
  ["分享讲座", "谁都能来", ["签到、广场提问"]],
  ["休闲局", "谁都能来", ["签到"]],
  ["其他活动", "谁都能来", ["自选现场板块"]],
  ["比赛", "我来审核", ["日程、签到、组队 → 项目看板 → 比赛"]],
];

function localReply(state, request) {
  const path = new URL(request.url()).pathname;
  const event = "/api/events/" + draftId;
  if (request.method() === "GET") {
    if (path === event) return { json: state.event };
    if (path === event + "/roster") return { json: emptyRoster() };
    if (path === event + "/roster/form") return { json: { form: null } };
    return;
  }
  assert.equal(request.method(), "POST");
  if (path === "/api/events/ai-draft" && state.faulty) {
    state.suggestions++;
    return { json: { title: "不完整的建议" } };
  }
  const input = request.postDataJSON();
  if (path === event + "/publish") {
    state.publishes++;
    state.event = publish(state.event, input, state.attempts.at(-1));
    return { json: state.event };
  }
  assert.equal(path, "/api/events");
  state.attempts.push(input);
  state.event = reserve(input, state.owner, draftId);
  const invalid = state.faulty && state.attempts.length === 1;
  return { status: 201, json: invalid ? { ...state.event, id: "" } : state.event };
}

async function localWrites(page, faulty, owner) {
  const state = { attempts: [], publishes: 0, suggestions: 0, owner, faulty };
  await page.route(origin + "/api/**", async (route) => {
    try {
      const response = localReply(state, route.request());
      return response ? route.fulfill(response) : route.fallback();
    } catch (error) {
      state.failure ??= error;
      await route.abort();
    }
  });
  // 只隔离管理页的后续请求，发布、回读、邀请和进入后台都由实际页面操作。
  await page.route(destination, (route) =>
    route.fulfill({ contentType: "text/plain", body: "进入后台" }),
  );
  return state;
}

async function checkWidths(form) {
  const bad = await form.evaluate((node) => {
    const fields = node.querySelectorAll(
      ".ce-body,.ce-types,.ce-who,.ce-field,.ce-pair,.ce-preview,.ce-summary,.ce-foot",
    );
    return [node, ...fields]
      .filter((box) => box.clientWidth && box.scrollWidth > box.clientWidth + 1)
      .map((box) => box.className);
  });
  assert.deepEqual(bad, [], "建场表单不应出现横向溢出");
}

async function templates(page, form, images) {
  assert.equal(await form.locator(".ce-types button").count(), choices.length);
  assert(await button(form, "先选一种活动").isDisabled());
  for (const [name, expected, boards] of choices) {
    await choose(form, name, expected);
    // 三屏不再向主办方列出板块，改在模板说明核对原有的默认组合。
    const group = creationGroups().find(({ card }) => card.label === name);
    assert.deepEqual(
      group.templates.map((t) => t.display.boards),
      boards,
    );
    await checkWidths(form);
    if (images && name === "课程培训") images.push(await shot(page, folder, "create-academy"));
    if (group.templates.length > 1) {
      await button(form, "下一步").click();
      for (const variant of ["学术", "行业"]) {
        const choice = button(form, variant);
        await choice.click();
        assert.equal(await choice.getAttribute("aria-pressed"), "true");
      }
      await button(form, "上一步").click();
      await step(page, 1);
    }
  }
}

async function writeDetails(page, form) {
  await button(form, "下一步").click();
  await step(page, 2);
  await field(form, "活动叫什么").fill(title);
  await form.getByLabel(/介绍一下/).fill("一起观察河岸路口，做出方便新朋友出行的导航原型。");
  await schedule(form, "2032-01-10", "09:30", "18:00");
  await field(form, "在哪里").fill("青苇工坊");
  await field(form, "自己填人数").fill("120");
  assert(await form.getByRole("checkbox", { name: "满了可以排候补" }).isChecked());
  assert.equal(await button(form, "个人或组队都行").getAttribute("aria-pressed"), "true");
  await checkWidths(form);
}

async function badSuggestion(page, form, images) {
  await button(form, "上一步").click();
  await field(form, "说一句话让 AI 填").fill("在河岸办一场导航主题黑客松");
  await button(form, "AI 帮我填").click();
  await form.getByRole("alert").filter({ hasText: "没有读到能确定的内容" }).waitFor();
  assert.equal(await form.locator('.ce-types [aria-pressed="true"] b').innerText(), "比赛");
  images.push(await shot(page, folder, "create-suggestion-error"));
  await button(form, "下一步").click();
  assert.equal(await field(form, "活动叫什么").inputValue(), title);
}

async function submit(page, form, state, images) {
  assert.equal(state.attempts.length, 0);
  if (state.faulty) {
    await button(form, "发布").click();
    await form.getByRole("alert").filter({ hasText: "未收到完整的活动信息" }).waitFor();
    assert.equal(await form.locator(".ce-cover h3").innerText(), title);
    assert.equal(state.publishes, 0);
    images.push(await shot(page, folder, "create-save-retry"));
  }
  await button(form, "发布").click();
  await form.getByRole("heading", { name: "发布好了" }).waitFor();
  const manage = await invitationReady(
    page,
    state.faulty ? "/organizer/new/form" : "/organizer/new",
    state.event,
    "申请参加",
  );
  await form.getByRole("img", { name: title + "的海报" }).waitFor();
  await checkWidths(form);
  images.push(await shot(page, folder, "create-invitation" + (state.faulty ? "-retry" : "")));
  checkSubmission(state);
  await Promise.all([page.waitForURL(destination), manage.click()]);
}

function checkSubmission(state) {
  assert.equal(state.suggestions, state.faulty ? 1 : 0);
  assert.equal(state.attempts.length, state.faulty ? 2 : 1);
  assert.equal(state.publishes, 1);
  const result = state.attempts.at(-1);
  assert.deepEqual(result, state.attempts[0]);
  const {
    template_id,
    kind,
    join_policy,
    capacity,
    location,
    competition_entry,
    waitlist_enabled,
  } = result;
  assert.deepEqual(
    [
      template_id,
      kind,
      join_policy,
      result.title,
      capacity,
      location,
      competition_entry,
      waitlist_enabled,
    ],
    ["hackathon", "hackathon", "approval", title, 120, "青苇工坊", "either", true],
  );
  assert.equal(Date.parse(result.starts_at), Date.parse("2032-01-10T01:30:00Z"));
}

async function create(page, faulty, owner) {
  const images = [];
  const state = await localWrites(page, faulty, owner);
  try {
    await page.goto(origin + (faulty ? "/organizer/new/form" : "/organizer/new"));
    const form = await step(page, 1);
    if (!faulty) images.push(await shot(page, folder, "create-empty"));
    await templates(page, form, faulty ? null : images);
    await writeDetails(page, form);
    if (faulty) await badSuggestion(page, form, images);
    else {
      images.push(...(await sequence(page, folder, "create-hackathon", ".ce-body")));
      await page.reload();
      await step(page, 2);
      await form.getByText("已恢复上次的草稿").waitFor();
      assert.equal(await field(form, "活动叫什么").inputValue(), title);
    }
    await preview(page, title, "申请参加");
    await checkWidths(form);
    if (!faulty) images.push(await shot(page, folder, "create-preview"));
    await submit(page, form, state, images);
    if (state.failure) throw state.failure;
    return { faulty, images, writes: state.attempts.length, publishes: state.publishes };
  } catch (error) {
    throw state.failure ?? error;
  }
}

async function run(browser, fixtures) {
  const evidence = [];
  for (const viewport of viewports) {
    if (width !== "both" && String(viewport.width) !== width) continue;
    for (const faulty of [false, true]) {
      const test = fixtureFor(await eventFor(1), "simple");
      fixtures.use(test);
      const result = await withReview(browser, viewport, test, true, (page) =>
        create(page, faulty, test.member["/api/account/me"].id),
      );
      evidence.push({ width: viewport.width, ...result });
      console.info(
        "建场通过",
        viewport.width,
        faulty ? "异常与重试" : "手动建场",
        result.images.length,
      );
    }
  }
  await writeFile(join(folder, "create-" + width + ".json"), JSON.stringify(evidence, null, 2));
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
try {
  const fixtures = await openFixtures(browser);
  try {
    await run(browser, fixtures);
  } finally {
    fixtures.close();
  }
} finally {
  await browser.close();
}
