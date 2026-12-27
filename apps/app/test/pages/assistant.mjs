// 与本目录其他页面检查共用虚构账号，所有接口在浏览器中拦截，不需要后端或模型。
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { origin, setup, finish } from "./backend.mjs";
import { date, me } from "./fixtures.mjs";

const candidate = {
  id: randomUUID(),
  recommendation_id: randomUUID(),
  reason: "对方写道「测试过纸桥承重」，你可以就这件事向对方请教。",
  name: "纸桥设计员",
  tagline: "折纸结构与承重实验",
  tags: ["纸样"],
};
const input = (page) => page.getByLabel("输入框", { exact: true }).first();
const card = (page) => page.getByRole("article", { name: "第 1 位 " + candidate.name });
const changed = (page) => page.evaluate(() => window.dispatchEvent(new Event("jiaoji-account")));
const recheck = (page) => page.getByRole("button", { name: "重新核对", exact: true });

function home(data, unpublished = "empty") {
  const event = data["/events"].joined[0];
  const published = Boolean(data["/me"].profile_published_at);
  const phase = { id: "making", label: "一起动手", goal: "找到能一起解决问题的人" };
  const via = published ? "talk" : "discover";
  const result = {
    event_id: event.id,
    as_of: date,
    profile: { state: published ? "published" : unpublished },
    recommend: { state: published ? "available" : "locked", via, goal: phase.goal },
    assistants: published
      ? { people: true, activity: true }
      : { people: false, people_enabled: true, activity: true },
    slots: [],
    phases: [phase],
    current_phase: phase.id,
    phase_gap: false,
    ended: false,
    issues: [],
  };
  data[`/events/${event.id}/home`] = result;
  return result;
}

function stream(module, denied) {
  const message = (event, data) => "event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n";
  const delta = module === "activity" ? "日程在东厅" : "本轮候选介绍";
  return (
    message("message.delta", { message_id: "response", delta }) +
    message("ui.directive", { tool: "ui.show_people", args: { people: [candidate] } }) +
    (denied ? message("run.error", { code: "forbidden" }) : message("message.done", {}))
  );
}

async function conversations(test) {
  const state = { denied: false, interrupt: false, turns: [], streams: 0 };
  const access = new Map();
  await test.page.route("**/api/conversations/*/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const [id, action] = url.pathname.split("/").slice(-2);
    if (action === "turns") {
      const { module, event_id: requested } = route.request().postDataJSON();
      state.turns.push(module);
      const user_id = test.data["/me"].id;
      const event_id = test.data["/events"].joined[0].id;
      assert.equal(requested, event_id);
      access.set(id, { user_id, event_id, module, reviewable: true });
      return route.fulfill({
        contentType: "text/event-stream",
        body: stream(module, state.interrupt),
      });
    }
    const review = access.get(id);
    if (!review || state.denied)
      return route.fulfill({ status: 403, json: { error: { code: "forbidden" } } });
    if (action === "access") return route.fulfill({ json: review });
    if (action !== "stream") return route.abort();
    state.streams++;
    return route.fulfill({
      contentType: "text/event-stream",
      body: stream(review.module, state.interrupt),
    });
  });
  return state;
}

async function seed(page) {
  await page.addInitScript((owner) => {
    if (sessionStorage.getItem("prepared")) return;
    sessionStorage.setItem("prepared", "1");
    const meta = { id: "older", module: "people", title: "旧记录中的人名", updatedAt: 1 };
    const blob = JSON.stringify({
      conversationId: meta.id,
      round: 1,
      entries: [{ id: 1, kind: "ai", text: "旧记录中的人名" }],
    });
    localStorage.setItem("jiaoji-agent:people:" + owner, blob);
    localStorage.setItem("jiaoji-agent-thread:" + meta.id, blob);
    localStorage.setItem("jiaoji-agent-history:" + owner, JSON.stringify([meta]));
  }, me.id);
}

async function send(page) {
  await input(page).fill("问一个问题");
  await page.getByRole("button", { name: "发送", exact: true }).first().click();
}

async function concealed(page) {
  const visible = await page.evaluate(() => document.body.textContent);
  assert(
    !visible.includes("纸桥设计员") &&
      !visible.includes("本轮候选介绍") &&
      !visible.includes("旧记录中的人名"),
  );
  assert.equal(await card(page).count(), 0);
}

async function locked(test, state) {
  const { page } = test;
  home(test.data);
  await seed(page);
  await page.goto(origin + "/find");
  await page.getByRole("link", { name: "去做画像" }).waitFor();
  await concealed(page);
  assert.equal(await input(page).count(), 0);
  assert.equal(state.turns.length, 0);
  assert(!test.calls.some((call) => call.key.endsWith("/people")));
  await page.getByRole("link", { name: "活动问答" }).click();
  await send(page);
  await page.getByText("日程在东厅", { exact: true }).waitFor();
  assert.equal(await page.locator(".ui-as-bar__title").first().textContent(), "活动问答");
  await concealed(page);
  assert.deepEqual(state.turns, ["activity"]);
}

async function openCard({ page, data, calls }) {
  const key = "/match/people/" + candidate.id;
  const profile = structuredClone(data["/profiles/shiori/page"].profile);
  profile.owner.displayName = candidate.name;
  const event = data["/events"].joined[0].id;
  data[key] = { brief: candidate, page: profile, facts: [] };
  const item = card(page);
  const drawer = page.getByRole("dialog", { name: candidate.name + "的画像" });
  for (const hit of [item.locator(".pp-tile-avatar"), item.getByText(candidate.reason)]) {
    await hit.click();
    await drawer.locator(".profile-paper").waitFor();
    const query = new URLSearchParams(calls.findLast((call) => call.key === key).query);
    assert.equal(query.get("event_id"), event);
    assert.equal(query.get("recommendation_id"), candidate.recommendation_id);
    await drawer.getByRole("button", { name: "回到对话" }).click();
    await item.waitFor();
  }
}

async function introduce({ page, data, calls }) {
  const key = "/contacts/requests";
  const requests = () => calls.filter((call) => call.key === key);
  const receipt = { id: randomUUID(), status: "pending", already_sent: false };
  data[key] = receipt;
  await card(page)
    .getByRole("button", { name: /我想认识/ })
    .click();
  const sheet = page.getByRole("dialog", { name: "发送介绍请求" });
  await sheet.getByRole("textbox").fill("想聊聊怎样测试承重。");
  await sheet.getByRole("button", { name: "检查留言并继续" }).click();
  assert.equal(requests().length, 0);
  await sheet.getByRole("button", { name: "确认发送" }).click();
  await sheet.getByRole("link", { name: "查看收件箱" }).waitFor();
  assert.equal(requests().length, 1);
  const body = JSON.parse(requests()[0].body);
  assert.equal(body.target_id, candidate.id);
  assert.equal(body.event_id, data["/events"].joined[0].id);
  assert.equal(body.recommendation_id, candidate.recommendation_id);
  assert(body.request_id);
  await sheet.getByRole("button", { name: "回到对话" }).click();
}

async function checkStorage(page) {
  const stored = await page.evaluate(() => Object.values(localStorage).join());
  const privateText = [
    candidate.name,
    "本轮候选介绍",
    "旧记录中的人名",
    "问一个问题",
    "怎样测试承重",
  ];
  assert(!privateText.some((value) => stored.includes(value)));
}

async function limited({ page, data }, state) {
  const info = home(data);
  info.ended = true;
  info.recommend.state = "history";
  state.denied = true;
  await changed(page);
  const history = page.getByRole("link", { name: "查看推荐记录" });
  await history.waitFor();
  assert.equal(await history.getAttribute("href"), `/discover?event=${info.event_id}&via=history`);
  await concealed(page);
  assert.equal(await input(page).count(), 0);
  state.denied = false;
  await page.getByRole("link", { name: "回看活动问答" }).click();
  await page.getByText("日程在东厅", { exact: true }).waitFor();
  assert.equal(await input(page).count(), 0);
  await concealed(page);
  info.ended = false;
  info.recommend.state = "available";
  info.assistants.people = false;
  await page.goto(origin + "/find");
  await page.getByRole("status").filter({ hasText: "暂未开放对话找人" }).waitFor();
  await concealed(page);
  assert.equal(await input(page).count(), 0);
  await page.getByRole("link", { name: "活动问答" }).waitFor();
  info.assistants.people = true;
  await changed(page);
  await card(page).waitFor();
}

async function review(test, state) {
  const { data, page } = test;
  data["/me"] = { ...me, profile_published_at: date };
  home(data);
  await page.goto(origin + "/find");
  await send(page);
  await card(page).waitFor();
  assert.deepEqual(state.turns, ["activity", "people"]);
  await page.getByText("一起动手", { exact: true }).waitFor();
  await openCard(test);
  await introduce(test);
  await checkStorage(page);
  await page.reload();
  await card(page).waitFor();
  assert.equal(state.streams, 1);
  state.denied = true;
  await changed(page);
  await recheck(page).waitFor();
  await concealed(page);
  assert.equal(state.streams, 1);
  state.denied = false;
  await recheck(page).click();
  await card(page).waitFor();
  await limited(test, state);
  await page.route("**/api/match/people/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "not_found" } } }),
  );
  await card(page)
    .getByRole("button", { name: /看第 1 位.*的详情/ })
    .click();
  await recheck(page).waitFor();
  await concealed(page);
  data["/me"] = { ...me };
  home(data, "draft");
  await changed(page);
  await page.getByRole("link", { name: "继续做画像" }).waitFor();
  await concealed(page);
  assert.equal(state.turns.length, 2);
}

async function switched(test, state) {
  const { page, data } = test;
  data["/me"] = { ...me, profile_published_at: date };
  home(data);
  await changed(page);
  await card(page).waitFor();
  const original = data["/events"];
  data["/events"] = {
    ...original,
    joined: [{ ...original.joined[0], id: randomUUID(), title: "另一场纸桥活动" }],
  };
  home(data);
  await changed(page);
  await card(page).waitFor({ state: "detached" });
  await input(page).waitFor();
  await concealed(page);
  data["/events"] = original;
  await changed(page);
  await card(page).waitFor();
  const other = { ...data["/me"], id: randomUUID(), display_name: "虚构画匠" };
  data["/account/me"] = other;
  data["/me"] = other;
  await changed(page);
  await card(page).waitFor({ state: "detached" });
  await input(page).waitFor();
  await concealed(page);
  assert.equal(state.turns.length, 2);
  state.interrupt = true;
  await send(page);
  await recheck(page).waitFor();
  await concealed(page);
  assert.equal(state.turns.length, 3);
}

async function exercise(browser, viewport) {
  const test = await setup(browser, viewport);
  const state = await conversations(test);
  try {
    await locked(test, state);
    await review(test, state);
    await switched(test, state);
    assert(
      await test.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    );
    await finish(test);
    console.info(viewport.width, "找人、问答、介绍、回看与撤权检查通过");
  } finally {
    if (!test.page.isClosed()) await test.page.close();
  }
}

function storedProfile({ owner, event_id }) {
  const entries = ["地图", "设计", "折纸"].map((text, index) => ({
    text,
    kind: "me",
    id: index + 1,
  }));
  localStorage.setItem(
    "jiaoji-agent:profile:" + owner + (event_id ? ":" + event_id : ""),
    JSON.stringify({ conversationId: "sample", round: 3, entries }),
  );
  localStorage.setItem("jiaoji-onboarding-handoff:" + owner + ":sample", "local");
}

async function prepareProfile({ page, data, threads }, mode) {
  home(data);
  const event_id = mode === "direct" ? null : data["/events"].joined[0].id;
  threads.set("sample", { module: "profile", user_id: me.id, event_id, reviewable: true });
  await page.addInitScript(storedProfile, { owner: me.id, event_id });
  data["/account/consents"] = {
    consents: [{ purpose: "match", revokedAt: date }],
    policy_versions: { match: "m1" },
  };
  await page.route(/\/api\/me\/profile\/publish(\?|$)/, (route) => {
    data["/me"] = { ...me, profile_published_at: date };
    home(data);
    if (mode === "switch") {
      const current = data["/events"];
      data["/events"] = { ...current, joined: [{ ...current.joined[0], id: randomUUID() }] };
      home(data);
    }
    return route.fulfill({
      json: {
        ...data["/me/profile/draft"],
        published_no: 1,
        public_page: false,
        public_profile: null,
      },
    });
  });
}

async function handoff(browser, viewport, mode) {
  const test = await setup(browser, viewport);
  const { page, data } = test;
  const original = data["/events"].joined[0].id;
  try {
    await prepareProfile(test, mode);
    if (mode === "direct") {
      await page.goto(origin + "/chat");
    } else {
      await page.goto(origin + "/find");
      await page.getByRole("link", { name: "去做画像" }).click();
      await page.waitForURL(origin + "/chat?from=find&event=" + original + "&via=talk");
    }
    await page
      .locator(".pp-quick-publish")
      .getByRole("button", { name: /发布我的画像/ })
      .click();
    if (mode === "direct") {
      await page.getByRole("dialog", { name: "发布好了" }).waitFor();
    } else {
      await page.waitForURL(origin + (mode === "switch" ? "/events" : "/find?event=" + original), {
        timeout: 12_000,
      });
      if (mode === "same") await input(page).waitFor();
    }
    assert(!test.calls.some((call) => call.key.endsWith("/turns")));
    await finish(test);
    console.info(viewport.width, "发布去向通过", mode);
  } finally {
    if (!page.isClosed()) await page.close();
  }
}

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  headless: true,
});
try {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await exercise(browser, viewport);
    for (const mode of ["same", "switch", "direct"]) await handoff(browser, viewport, mode);
  }
} finally {
  await browser.close();
}
