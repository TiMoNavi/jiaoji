// 本机模拟两场活动和账号切换。只回放虚构的访谈响应，不调用模型。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { setup, finish, origin } from "./backend.mjs";
import { eventId, me, profileSession, reusablePath } from "./fixtures.mjs";
import { stageOf } from "./phase3/wizard.mjs";

const second = "3eaefe1d-e77a-41ed-92d6-927c83a35f68";
const ended = "dce0baeb-5b81-468b-8254-637d04ba88e7";
const firstNote = "这场我画河岸图";
const secondNote = "我在纸桥工坊做模型";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const turns = (test) => test.calls.filter((call) => call.key.endsWith("/turns"));
const path = (id) => origin + "/chat" + (id ? "?event=" + id : "");
const profileCall = ({ key }) => key.startsWith("/me/profile/");

function activities(data) {
  const first = data["/events"].joined[0];
  const other = { ...first, id: second, code: "PAPER4", title: "纸桥工坊" };
  const past = {
    ...first,
    id: ended,
    code: "WALK52",
    title: "往届步行节",
    ends_at: "2030-12-25T01:00:00.000Z",
  };
  data["/events"] = { organized: [], joined: [first, other, past] };
  data["/materials"] = { items: [] };
  for (const id of [first.id, other.id])
    data["/match/events/" + id + "/needs"] = {
      default_visibility: "members",
      writable: true,
      items: [],
    };
}

async function enter(test, id) {
  const { page, data } = test;
  const selected = data["/events"].joined.find((row) => row.id === id);
  data["/me/profile/draft"] = {
    ...data["/me/profile/draft"],
    event: id === ended ? null : (selected ?? null),
  };
  const before = test.calls.length;
  await page.goto(path(id));
  await stageOf(page, "welcome").or(stageOf(page, "chat")).waitFor();
  const welcome = await stageOf(page, "welcome").count();
  if (welcome) await button(page, "让小云来访谈").click();
  await button(page, "重新聊").waitFor();
  const calls = test.calls.slice(before);
  const reusable = calls.filter((call) => call.key.endsWith("/mine/reusable"));
  if (welcome && id && id !== ended) assert(reusable.length > 0);
  for (const call of reusable) {
    assert(id && id !== ended);
    assert.equal(call.key, reusablePath(id));
    assert.equal(call.verb, "GET");
  }
  const requests = calls.filter(profileCall);
  assert(requests.some((row) => row.key === "/me/profile/draft"));
  assert(requests.some((row) => row.key === "/me/profile/first-step"));
  for (const request of requests) assert.equal(request.query, id ? "?event_id=" + id : "");
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
}

function checkTurn(test, id, expectedText) {
  const latest = turns(test).at(-1);
  const body = JSON.parse(latest.body);
  assert.equal(body.module, "profile");
  assert.equal(body.event_id, id);
  if (!id) assert(!Object.hasOwn(body, "event_id"));
  if (expectedText) assert(body.text.includes(expectedText));
  return latest.key.split("/")[2];
}

async function speak(test, id, text) {
  const { page } = test;
  const owner = test.data["/account/me"].id;
  const key = "jiaoji-agent:profile:" + owner + (id ? ":" + id : "");
  const before = turns(test).length;
  await page.getByLabel("输入框", { exact: true }).first().fill(text);
  await button(page, "发送").click();
  await page.locator("main").getByText(text, { exact: true }).first().waitFor();
  await page.waitForFunction(({ key, text }) => localStorage.getItem(key)?.includes(text), {
    key,
    text,
  });
  assert.equal(turns(test).length, before + 1);
  return checkTurn(test, id, text);
}

async function firstVisits(test) {
  const { page } = test;
  await enter(test, eventId);
  const a = checkTurn(test, eventId, "河岸创作夜");
  assert.equal(await speak(test, eventId, firstNote), a);
  await enter(test, second);
  assert.equal(await page.getByText(firstNote, { exact: true }).count(), 0);
  const b = checkTurn(test, second, "纸桥工坊");
  assert.notEqual(a, b);
  assert.equal(await speak(test, second, secondNote), b);
  const before = turns(test).length;
  await enter(test, eventId);
  assert.equal(turns(test).length, before);
  await page.locator("main").getByText(firstNote, { exact: true }).first().waitFor();
  assert.equal(await page.getByText(secondNote, { exact: true }).count(), 0);
  assert(test.calls.some((call) => call.key === "/conversations/" + a + "/access"));
  assert.equal(await speak(test, eventId, "补充河岸路线"), a);
  return { a, b };
}

async function generalAndEnded(test, { a, b }) {
  const { page } = test;
  await enter(test);
  const generic = checkTurn(test, undefined, "通用清单");
  assert(![a, b].includes(generic));
  assert.equal(await speak(test, undefined, "通用访谈的笔记"), generic);
  await enter(test, ended);
  const past = checkTurn(test, ended, "通用清单");
  assert(![a, b, generic].includes(past));
  assert.equal(await page.getByText("通用访谈的笔记", { exact: true }).count(), 0);
  assert.doesNotMatch(JSON.parse(turns(test).at(-1).body).text, /往届步行节|纸桥工坊|河岸创作夜/);
  const before = turns(test).length;
  await enter(test);
  await page.locator("main").getByText("通用访谈的笔记", { exact: true }).first().waitFor();
  assert.equal(turns(test).length, before);
}

async function checkAccess(test, { b }) {
  const { page, threads } = test;
  const original = threads.get(b);
  const before = turns(test).length;
  for (const rejected of [
    { event_id: eventId },
    { event_id: null },
    { module: "event" },
    { user_id: ended },
    { reviewable: false },
  ]) {
    threads.set(b, { ...original, ...rejected });
    await page.goto(path(second));
    await button(page, "重新核对").waitFor();
    assert.equal(await page.getByText(secondNote, { exact: true }).count(), 0);
    assert.equal(await page.locator(".iv-thread textarea").count(), 0);
    assert.equal(turns(test).length, before);
  }
  threads.set(b, original);
  await button(page, "重新核对").click();
  await page.locator("main").getByText(secondNote, { exact: true }).first().waitFor();
  assert.equal(turns(test).length, before);
  assert.equal(await speak(test, second, "补充纸桥做法"), b);
}

async function switchAccount(test, { b }) {
  const { page, data } = test;
  const other = profileSession(data["/profiles/shiori"]);
  const previous = Object.fromEntries(Object.keys(other).map((key) => [key, data[key]]));
  Object.assign(data, other);
  const before = test.calls.length;
  await enter(test, second);
  assert.equal(await page.getByText(secondNote, { exact: true }).count(), 0);
  assert(!test.calls.slice(before).some((row) => row.key.includes(b)));
  const next = checkTurn(test, second);
  assert.notEqual(next, b);
  assert.equal(await speak(test, second, "另一位参与者的选择"), next);
  Object.assign(data, previous);
  await enter(test, second);
  await page.locator("main").getByText(secondNote, { exact: true }).first().waitFor();
  assert.equal(await page.getByText("另一位参与者的选择", { exact: true }).count(), 0);
}

async function reenter(test, { b }) {
  const { page } = test;
  const before = turns(test).length;
  // 页面可能取消首次读取并再次核对。直到本人走完登录页，身份始终是访客。
  const account = origin + "/api/account/me";
  const anonymous = (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: "unauthorized", message: "请重新登录" } },
    });
  await page.route(account, anonymous);
  await page.route(origin + "/login?*", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>虚构登录</p>" }),
  );
  const destination = "/chat?from=find&event=" + second + "&via=discover&direction=interest";
  const checkpoint = test.calls.length;
  await page.goto(origin + destination);
  const login = button(page, "登录后继续");
  await login.waitFor();
  assert.equal(await page.getByText(secondNote, { exact: true }).count(), 0);
  await page.reload();
  await login.waitFor();
  assert.equal(await page.getByText(secondNote, { exact: true }).count(), 0);
  await login.click();
  await page.waitForURL(origin + "/login?*");
  const target = new URL(page.url()).searchParams.get("return_to");
  assert.equal(target, destination);
  const calls = test.calls.slice(checkpoint);
  assert(!calls.some((row) => profileCall(row) || row.key.startsWith("/conversations/")));
  await page.unroute(account, anonymous);
  await page.goto(origin + target);
  await page.locator("main").getByText(secondNote, { exact: true }).first().waitFor();
  assert.equal(turns(test).length, before);
  assert.equal(await speak(test, second, "重新登录后继续"), b);
}

async function resumeFromReview(test) {
  const { page } = test;
  const before = turns(test).length;
  const returnTo = page.url();
  await button(stageOf(page, "chat"), "下一步").click();
  await button(stageOf(page, "need"), "还没想好").click();
  await button(stageOf(page, "photos"), "先用默认头像").click();
  await button(page, "都对，看看效果").waitFor();
  if (page.viewportSize().width < 500) await button(page, "Open sidebar").click();
  const history = page.locator(".ui-as-side__history-row").getByText(secondNote, { exact: true });
  await history.click();
  await page.locator("main").getByText(secondNote, { exact: true }).first().waitFor();
  assert.equal(page.url(), returnTo);
  assert.equal(turns(test).length, before);
}

function cards() {
  const ask = {
    card_id: "route",
    questions: [
      {
        question: "想在哪儿一起画地图？",
        multi: false,
        options: [{ label: "沿河", writes_text: "我喜欢沿河散步" }, { label: "山上" }],
      },
    ],
  };
  const confirm = {
    card_id: "check",
    items: [
      { fact: "f_7Kx2mP9q", block: "interests", text: "喜欢徒步" },
      { fact: "f_7Kx2mP9r", block: "interests", text: "喜欢露营" },
    ],
  };
  return [
    { tool: "ui.ask", args: ask },
    { tool: "ui.confirm_facts", args: confirm },
  ];
}

async function openCard(test, directive) {
  const { page, data, threads } = test;
  const conversationId = "card-" + directive.args.card_id;
  const entries = [{ id: 1, kind: "profile-ui", round: 1, directive }];
  const key = "jiaoji-agent:profile:" + me.id + ":" + second;
  await page.evaluate(({ key, saved }) => localStorage.setItem(key, JSON.stringify(saved)), {
    key,
    saved: { conversationId, entries, round: 1 },
  });
  threads.set(conversationId, {
    user_id: me.id,
    module: "profile",
    event_id: second,
    reviewable: true,
  });
  for (const action of ["cards/route/pick", "facts/confirm", "facts/reject"]) {
    data["/me/profile/" + action] = data["/me/profile/draft"];
  }
  await enter(test, second);
}

async function cardActions(test) {
  const { page } = test;
  const start = test.calls.length;
  const [ask, confirm] = cards();
  await openCard(test, ask);
  await page.getByRole("option", { name: /沿河/ }).click();
  await button(page, "就这些").click();
  await page
    .locator("main")
    .getByText(/先聊聊你做过的地图/)
    .first()
    .waitFor();
  assert.equal(checkTurn(test, second, "沿河"), "card-route");
  await openCard(test, confirm);
  await button(page, "不要").last().click();
  await button(page, "确认 1 条").click();
  await page
    .locator("main")
    .getByText(/先聊聊你做过的地图/)
    .first()
    .waitFor();
  assert.equal(checkTurn(test, second, "移除了 1 条"), "card-check");
  const writes = test.calls.slice(start).filter((row) => profileCall(row) && row.verb === "POST");
  assert.deepEqual(
    writes.map((row) => row.key),
    ["/me/profile/cards/route/pick", "/me/profile/facts/confirm", "/me/profile/facts/reject"],
  );
  for (const write of writes) assert.equal(write.query, "?event_id=" + second);
}

async function unavailable(test) {
  const { data, page } = test;
  data["/events"].joined = data["/events"].joined.filter((row) => row.id !== second);
  const before = test.calls.length;
  for (const id of [second, second + "&event=" + eventId, "bad"]) {
    await page.goto(path(id) + "&step=review");
    await page.getByText(/暂时无法进入这场活动的访谈/).waitFor();
    assert.equal(await page.getByText(secondNote, { exact: true }).count(), 0);
    assert.equal(
      await page.getByRole("link", { name: "制作通用画像" }).getAttribute("href"),
      "/chat",
    );
  }
  assert(
    !test.calls
      .slice(before)
      .some((call) => profileCall(call) || call.key.startsWith("/conversations/")),
  );
}

async function exercise(browser, viewport) {
  const test = await setup(browser, viewport);
  try {
    activities(test.data);
    const ids = await firstVisits(test);
    await generalAndEnded(test, ids);
    await checkAccess(test, ids);
    await switchAccount(test, ids);
    await reenter(test, ids);
    await resumeFromReview(test);
    await cardActions(test);
    await unavailable(test);
    await finish(test);
    console.info(viewport.width, "通用及指定场访谈、跨场恢复、账号切换、失效和已结束场通过");
  } finally {
    if (!test.page.isClosed()) await test.page.close();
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
  ])
    await exercise(browser, viewport);
} finally {
  await browser.close();
}
