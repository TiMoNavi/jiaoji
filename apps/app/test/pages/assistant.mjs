// 与本目录其他页面检查共用虚构账号，所有接口在浏览器中拦截，不需要后端或模型。
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { origin, setup, finish } from "./backend.mjs";
import { date, me, profileSession, reusablePath } from "./fixtures.mjs";
import { assistantHome as home } from "./member-home.mjs";
import { prepareFilledProfile, previewPanel } from "./phase3/wizard.mjs";

const candidate = {
  id: randomUUID(),
  recommendation_id: randomUUID(),
  reason: "对方写道「测试过纸桥承重」，你可以就这件事向对方请教。",
  name: "纸桥设计员",
  tagline: "折纸结构与承重实验",
  tags: ["纸样"],
};
const schedule = "日程在哪个厅？";
const search = "谁测试过纸桥承重？";
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const input = (page) => page.getByLabel("输入框", { exact: true }).first();
const card = (page) => page.getByRole("article", { name: "第 1 位 " + candidate.name });
const changed = (page) => page.evaluate(() => window.dispatchEvent(new Event("jiaoji-account")));
const recheck = (page) => button(page, "重新核对");

function stream({ module, text }, denied) {
  const message = (event, data) => "event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n";
  const delta = text === schedule ? "日程在东厅" : "本轮候选介绍";
  // 故意让仅可问活动的回复夹带人物指令，检查未发布时不会渲染。
  const people = module === "activity" || text === search;
  const card = { tool: "ui.show_people", args: { people: [candidate] } };
  return (
    (people ? message("ui.directive", card) : "") +
    message("message.delta", { message_id: randomUUID(), delta }) +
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
    if (id === "drafts" && action === "application") return route.fallback();
    if (action === "turns") {
      const { module, event_id, text } = route.request().postDataJSON();
      assert.equal(event_id, test.data["/events"].joined[0].id);
      const scope = { user_id: test.data["/me"].id, event_id, module, reviewable: true };
      if (access.has(id)) assert.deepEqual(access.get(id), scope);
      access.set(id, scope);
      const body = stream({ module, text }, state.interrupt);
      state.turns.push({ id, module, text, body });
      return route.fulfill({ contentType: "text/event-stream", body });
    }
    const review = access.get(id);
    if (!review || state.denied)
      return route.fulfill({ status: 403, json: { error: { code: "forbidden" } } });
    if (action === "access") return route.fulfill({ json: review });
    if (action !== "stream") return route.abort();
    state.streams++;
    const replies = state.turns.filter((turn) => turn.id === id);
    const body = replies.map((turn) => turn.body).join("");
    return route.fulfill({ contentType: "text/event-stream", body });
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

async function send(page, text) {
  await input(page).fill(text);
  await button(page, "发送").first().click();
}

async function concealed(page) {
  const visible = await page.evaluate(() => document.body.textContent);
  assert.doesNotMatch(visible, /纸桥设计员|本轮候选介绍|旧记录中的人名/);
  assert.equal(await card(page).count(), 0);
}

async function locked(test, state) {
  const { page, data, calls } = test;
  const info = home(data);
  await seed(page);
  await page.goto(origin + "/find?event=" + info.event_id);
  await page.getByRole("link", { name: "去做画像" }).waitFor();
  await concealed(page);
  assert(await input(page).isEditable());
  assert.equal(state.turns.length, 0);
  await send(page, schedule);
  await page.getByText("日程在东厅", { exact: true }).waitFor();
  assert.equal(await page.locator(".ui-as-bar__title").first().textContent(), "活动助手");
  await concealed(page);
  assert(!calls.some((call) => call.key.startsWith("/match/")));
  assert.deepEqual(
    Array.from(state.turns, (turn) => turn.module),
    ["activity"],
  );
}

async function openCard({ page, data, calls }) {
  const key = "/match/people/" + candidate.id;
  const profile = structuredClone(data["/profiles/shiori/page"].profile);
  profile.owner.displayName = candidate.name;
  const event = data["/events"].joined[0].id;
  data[key] = { brief: candidate, page: profile, facts: [] };
  data["/contacts/inbox"] = { incoming: [], outgoing: [], contacts: [], pending_limit: 20 };
  const item = card(page);
  const drawer = page.getByRole("dialog", { name: candidate.name + "的完整画像" });
  assert.equal(await item.getByRole("button").count(), 1);
  assert.equal(await item.getByText(candidate.reason).count(), 0);
  for (const hit of [item.locator(".person-slip img"), item.getByText(candidate.name)]) {
    const start = calls.length;
    await hit.click();
    await drawer.locator(".profile-paper").waitFor();
    const current = calls.slice(start);
    const query = new URLSearchParams(current.find((call) => call.key === key).query);
    assert.equal(query.get("event_id"), event);
    assert.equal(query.get("recommendation_id"), candidate.recommendation_id);
    const inbox = current.find((call) => call.key === "/contacts/inbox" && call.query);
    assert.equal(inbox.query, "?peer_id=" + candidate.id);
    await button(drawer, "关闭").click();
    await item.waitFor();
  }
}

async function introduce({ page, data, calls }) {
  const key = "/contacts/requests";
  const source = {
    target_id: candidate.id,
    event_id: data["/events"].joined[0].id,
    recommendation_id: candidate.recommendation_id,
  };
  const requests = () => calls.filter((call) => call.key === key);
  data[key] = { id: randomUUID(), status: "pending", already_sent: false };
  const draft = "/conversations/drafts/application";
  data[draft] = {
    message: "我在画地图，想请教纸桥承重。",
    mine: "画地图",
    theirs: "测试过纸桥承重",
  };
  await card(page).getByRole("button").click();
  await button(page.getByRole("dialog"), "想认识").click();
  const sheet = page.getByRole("dialog", { name: "好友申请" });
  await sheet.getByText("AI 写了一版，你可以直接修改。").waitFor();
  const field = sheet.getByLabel("申请理由");
  assert.equal(await field.inputValue(), data[draft].message);
  const draftBody = calls.find((call) => call.key === draft).body;
  assert.deepEqual(JSON.parse(draftBody), { ...source, variant: 0 });
  const message = "想聊聊怎样测试承重。";
  await field.fill(message);
  assert.equal(requests().length, 0);
  await button(sheet, "发送申请").click();
  await sheet.getByRole("link", { name: "查看收件箱" }).waitFor();
  assert.equal(requests().length, 1);
  const body = JSON.parse(requests()[0].body);
  assert(body.request_id);
  assert.deepEqual(body, { ...source, message, request_id: body.request_id });
  await button(sheet, "关闭").click();
}

async function checkStorage(page) {
  const stored = await page.evaluate(() => Object.values(localStorage).join());
  const privateText = [candidate.name, schedule, search, "怎样测试承重"];
  assert.doesNotMatch(stored, /日程在东厅|本轮候选介绍|旧记录中的人名|我在画地图/);
  assert(!privateText.some((value) => stored.includes(value)));
}

async function limited({ page, data }, state) {
  const info = home(data);
  info.ended = true;
  info.recommend.state = "history";
  state.denied = true;
  await changed(page);
  await recheck(page).waitFor();
  await concealed(page);
  assert.equal(await input(page).count(), 0);
  state.denied = false;
  await recheck(page).click();
  const history = page.getByRole("link", { name: "查看推荐记录" });
  await history.waitFor();
  assert.equal(await history.getAttribute("href"), `/discover?event=${info.event_id}&via=history`);
  await page.getByText("日程在东厅", { exact: true }).waitFor();
  assert.equal(await input(page).count(), 0);
  await concealed(page);
  info.ended = false;
  info.recommend.state = "available";
  info.assistants.people = false;
  await page.goto(origin + "/find");
  await page.getByText("日程在东厅", { exact: true }).waitFor();
  await concealed(page);
  assert(await input(page).isEditable());
  info.assistants.people = true;
  await changed(page);
  await card(page).waitFor();
}

async function review(test, state) {
  const { data, page } = test;
  data["/me"] = { ...me, profile_published_at: date };
  home(data);
  await page.goto(origin + "/find");
  const planet = page.locator('.find-planet[data-ready="true"]');
  await planet.waitFor();
  assert.match(await planet.locator(".find-direction").getAttribute("title"), /一起动手/);
  await send(page, schedule);
  await page.getByText("日程在东厅", { exact: true }).waitFor();
  await concealed(page);
  await send(page, search);
  await card(page).waitFor();
  const [before, first, next] = state.turns;
  const modules = state.turns.map((turn) => turn.module);
  assert.deepEqual(modules, ["activity", "people", "people"]);
  assert.deepEqual([first.text, next.text], [schedule, search]);
  assert.equal(first.id, next.id);
  assert.notEqual(before.id, first.id);
  await page.getByText("日程在东厅", { exact: true }).waitFor();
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
  await revoked(test, state);
}

async function revoked({ page, data, withdrawn }, state) {
  withdrawn.add("/match/people/" + candidate.id);
  await card(page).getByRole("button").click();
  await recheck(page).waitFor();
  await concealed(page);
  data["/me"] = { ...me };
  home(data, "draft");
  await changed(page);
  await page.getByRole("link", { name: "去做画像" }).waitFor();
  assert(await input(page).isEditable());
  await concealed(page);
  assert.equal(state.turns.length, 3);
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
  await page.locator('.find-planet[data-ready="true"]').waitFor();
  await concealed(page);
  data["/events"] = original;
  await changed(page);
  await card(page).waitFor();
  const other = { ...data["/me"], id: randomUUID(), handle: "huajiang", display_name: "虚构画匠" };
  Object.assign(data, profileSession(other));
  await changed(page);
  await card(page).waitFor({ state: "detached" });
  await page.locator('.find-planet[data-ready="true"]').waitFor();
  await concealed(page);
  assert.equal(state.turns.length, 3);
  state.interrupt = true;
  await send(page, search);
  await recheck(page).waitFor();
  await concealed(page);
  assert.equal(state.turns.length, 4);
}

async function exercise(browser, viewport) {
  const test = await setup(browser, viewport);
  const state = await conversations(test);
  try {
    await locked(test, state);
    await review(test, state);
    await switched(test, state);
    assert(await test.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await finish(test);
    console.info(viewport.width, "活动助手、同场问答找人、好友申请、回看与撤权检查通过");
  } finally {
    if (!test.page.isClosed()) await test.page.close();
  }
}

async function prepareProfile(test, mode) {
  const { page, data } = test;
  home(data);
  const event = mode === "direct" ? null : data["/events"].joined[0].id;
  await prepareFilledProfile(test, event);
  data["/account/consents"].consents = [{ purpose: "match", revokedAt: date }];
  await page.route(/\/api\/me\/profile\/publish(\?|$)/, (route) => {
    assert.equal(route.request().postDataJSON().owner_id, data["/account/me"].id);
    data["/me"] = { ...me, profile_published_at: date };
    home(data);
    if (mode === "switch") {
      const current = data["/events"];
      data["/events"] = { ...current, joined: [{ ...current.joined[0], id: randomUUID() }] };
      home(data);
    }
    const options = { published_no: 1, public_page: false, public_profile: null };
    return route.fulfill({ json: { ...data["/me/profile/draft"], ...options } });
  });
}

async function rosterFailure({ page, data }, event) {
  const planet = page.locator('.find-planet[data-ready="true"]');
  await planet.waitFor();
  const roster = data[`/match/events/${event}/planet`];
  roster.paused = true;
  await changed(page);
  await page.getByRole("status").filter({ hasText: "活动安排仍然可以问我" }).waitFor();
  assert(await input(page).isEditable());
  await concealed(page);
  roster.paused = false;
  await button(page, "重新找人").click();
  await planet.waitFor();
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
    await button(page, "去核对").click();
    const registration = test.calls.filter((item) => item.key.endsWith("/mine/reusable"));
    assert.equal(registration.length > 0, mode !== "direct");
    for (const item of registration) assert.equal(item.key, reusablePath(original));
    const preview = await previewPanel(page);
    await button(preview, "确认并发布").click();
    if (mode === "direct") {
      await page.getByRole("dialog", { name: "发布好了" }).waitFor();
    } else {
      await page.waitForURL(origin + (mode === "switch" ? "/events" : "/find?event=" + original), {
        timeout: 12_000,
      });
      if (mode === "same") await rosterFailure(test, original);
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
