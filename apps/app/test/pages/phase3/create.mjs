// node --import tsx apps/app/test/pages/phase3/create.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { EMPTY_EVENT_INFO, EventCreate, OwnedEvent } from "@jiaoji/schema";
import { owned } from "../fixtures.mjs";
import { fixtureFor, openFixtures, origin } from "./backend.mjs";
import { outputFolder, sequence, shot, viewports, withReview } from "./capture.mjs";
import { eventFor } from "./events.mjs";

const [directory, width = "both"] = process.argv.slice(2);
assert(["390", "1440", "both"].includes(width));
const folder = await outputFolder(directory);
const draftId = "d6ec5d7e-3b9f-4656-8280-49d4614453ff";
const destination = origin + "/organizer/" + draftId;
const button = (page, name) => page.getByRole("button", { name, exact: true });
const title = "河岸创作夜";
const choices = [
  ["学院", "roster", "日程、签到"],
  ["学术会议", "open", "日程 → 分场签到"],
  ["论坛", "approval", "日程、签到"],
  ["休闲活动", "open", "签到 + 打卡 → 抽奖"],
  ["自定义", "open", "自选现场板块"],
  ["黑客松", "approval", "日程、签到、组队 → 项目看板 → 比赛"],
];

function receipt(input) {
  return OwnedEvent.parse({
    ...owned,
    id: draftId,
    status: "draft",
    code: null,
    announcement: "",
    member_count: 0,
    pending_count: 0,
    kind: input.kind,
    audience: input.audience,
    join_policy: input.join_policy,
    info: { ...EMPTY_EVENT_INFO, ...input },
  });
}

async function localWrites(page, faulty) {
  const state = { attempts: [], unexpected: [], suggestions: 0 };
  await page.route(origin + "/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET") return route.fallback();
    if (path === "/api/events/ai-draft" && faulty) {
      state.suggestions++;
      return route.fulfill({ json: { title: "不完整的建议" } });
    }
    if (path !== "/api/events" || request.method() !== "POST") {
      state.unexpected.push(request.method() + " " + path);
      return route.abort();
    }
    const input = EventCreate.parse(request.postDataJSON());
    state.attempts.push(input);
    const saved = receipt(input);
    const invalid = faulty && state.attempts.length === 1;
    return route.fulfill({ status: 201, json: invalid ? { ...saved, id: "" } : saved });
  });
  // 本脚本只验建场提交和跳转目标。管理、现场与发布用各自的场景验证。
  await page.route(destination, (route) =>
    route.fulfill({ status: 200, contentType: "text/plain", body: "" }),
  );
  return state;
}

async function checkWidths(form) {
  const bad = await form.evaluate((node) => {
    const fields = node.querySelectorAll(
      ".host-layout,.host-options,.host-fields,.ap-pair,.host-preview,.host-save",
    );
    return [node, ...fields]
      .filter((box) => box.clientWidth && box.scrollWidth > box.clientWidth + 1)
      .map((box) => box.className);
  });
  assert.deepEqual(bad, [], "建场表单不应出现横向溢出");
}

async function templates(page, form, images) {
  const policy = form.getByRole("combobox", { name: "报名方式", exact: true });
  assert.equal(await form.getByRole("radio").count(), choices.length);
  assert.equal(await button(form, "发布活动").count(), 0);
  for (const [name, expected, boards] of choices) {
    await form.getByRole("radio", { name, exact: true }).check();
    assert.equal(await policy.inputValue(), expected);
    assert.equal(await form.locator(".host-plan strong").innerText(), boards);
    await checkWidths(form);
    if (images && name === "学院") images.push(await shot(page, folder, "create-academy"));
  }
}

async function writeDetails(form) {
  await form.getByPlaceholder("例如：智能硬件黑客松").fill(title);
  await form
    .getByPlaceholder("这场活动做什么", { exact: false })
    .fill("一起观察河岸路口，做出方便新朋友出行的导航原型。");
  const times = form.locator('input[type="datetime-local"]');
  await times.first().fill("2032-01-10T09:30");
  await times.last().fill("2032-01-10T18:00");
  await form.getByPlaceholder("例如：杭州 未来科技城").fill("青苇工坊");
  await form.getByRole("spinbutton", { name: "名额" }).fill("120");
  await form.getByRole("img", { name: title + "的海报" }).waitFor();
  await checkWidths(form);
}

async function failures(page, form, images) {
  const name = form.getByPlaceholder("例如：智能硬件黑客松");
  await name.fill(title);
  await form.getByLabel("说一句话，让 AI 起草").fill("在河岸办一场导航主题黑客松");
  await button(form, "起草").click();
  await form.getByRole("alert").filter({ hasText: "起草结果不完整" }).waitFor();
  assert.equal(await name.inputValue(), title);
  images.push(await shot(page, folder, "create-suggestion-error"));
  await writeDetails(form);
  await button(form, "保存草稿").click();
  await form.getByRole("alert").filter({ hasText: "未收到完整的活动信息" }).waitFor();
  assert.equal(await name.inputValue(), title);
  assert(await form.getByRole("radio", { name: "黑客松" }).isChecked());
  images.push(await shot(page, folder, "create-save-retry"));
}

async function submit(page, form, state, faulty) {
  await Promise.all([page.waitForURL(destination), button(form, "保存草稿").click()]);
  assert.deepEqual(state.unexpected, []);
  assert.equal(state.suggestions, faulty ? 1 : 0);
  assert.equal(state.attempts.length, faulty ? 2 : 1);
  const result = state.attempts.at(-1);
  assert(result.request_id && result.request_id === state.attempts[0].request_id);
  assert.deepEqual(
    [
      result.template_id,
      result.kind,
      result.join_policy,
      result.title,
      result.capacity,
      result.location,
    ],
    ["hackathon", "hackathon", "approval", title, 120, "青苇工坊"],
  );
  assert.equal(Date.parse(result.starts_at), Date.parse("2032-01-10T01:30:00Z"));
}

async function create(page, faulty) {
  const images = [];
  const state = await localWrites(page, faulty);
  await page.goto(origin + "/organizer/new/form");
  const form = page.locator(".host-editor");
  await form.waitFor();
  if (!faulty) images.push(await shot(page, folder, "create-empty"));
  await templates(page, form, faulty ? null : images);
  if (faulty) await failures(page, form, images);
  else {
    await writeDetails(form);
    images.push(...(await sequence(page, folder, "create-hackathon", ".host-editor")));
  }
  await submit(page, form, state, faulty);
  return { faulty, images, writes: state.attempts.length };
}

async function run(browser, fixtures) {
  const evidence = [];
  for (const viewport of viewports) {
    if (width !== "both" && String(viewport.width) !== width) continue;
    for (const faulty of [false, true]) {
      const test = fixtureFor(await eventFor(1), "simple");
      fixtures.use(test);
      const result = await withReview(browser, viewport, test, true, (page) =>
        create(page, faulty),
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
