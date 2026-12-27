// 复用本机 /chat 和虚构会话。页面的所有 API 由 backend.mjs 回放，不调用真实模型。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { setup, origin, finish } from "./backend.mjs";
import { date, me } from "./fixtures.mjs";

const read = "/account/consents";
const write = read + "/match";
const publish = "/me/profile/publish";
const draft = "/me/profile/draft";
const panel = (page) => page.locator(".pp-foot");
const quick = (page) => page.locator(".pp-quick-publish");
const recommend = (scope) => scope.getByRole("checkbox", { name: /允许同场的人用 AI/ });
const submit = (scope) =>
  scope.getByRole("button", { name: /发布我的画像|更新已发布的画像|更新我的画像/ });
const dialog = (page) => page.getByRole("dialog", { name: "发布好了" });
const attempts = (test) => test.calls.filter((item) => item.key === write || item.key === publish);
const changes = (test) =>
  attempts(test)
    .filter((item) => item.key === write)
    .map((item) => JSON.parse(item.body));
const published = (test) => attempts(test).filter((item) => item.key === publish);
const small = (page) => page.viewportSize().width === 390;
const revoked = { purpose: "match", policyVersion: "previous", revokedAt: date };

async function open(test, { previous, number = null } = {}) {
  const { page, data } = test;
  test.threads.set("sample", "profile");
  await page.addInitScript((id) => {
    const entries = ["纸艺", "工坊", "同伴"].map((text, index) => ({
      id: index + 1,
      kind: "me",
      text,
    }));
    const saved = { conversationId: "sample", round: entries.length, entries };
    localStorage.setItem("jiaoji-agent:profile:" + id, JSON.stringify(saved));
    localStorage.setItem("jiaoji-onboarding-handoff:" + id + ":sample", "local");
  }, me.id);
  data[read] = { consents: previous ? [previous] : [], policy_versions: { match: "current" } };
  data[draft] = { ...data[draft], published_no: number };
  data[write] = {};
  data[publish] = {
    ...data[draft],
    published_no: (number ?? 0) + 1,
    public_page: false,
    public_profile: null,
  };
  await page.goto(origin + "/chat");
  await quick(page).waitFor();
}

async function openPanel(page) {
  if (small(page)) await page.getByRole("button", { name: "Open 我的画像" }).click();
  const side = panel(page);
  await recommend(side).waitFor();
  return side;
}

async function backToChat(page) {
  if (small(page)) await page.keyboard.press("Escape");
  await recommend(quick(page)).waitFor();
  return quick(page);
}

async function firstDecline(test) {
  await open(test);
  const side = await openPanel(test.page);
  assert(await recommend(side).isChecked());
  await recommend(side).uncheck();
  assert.deepEqual(attempts(test), []);
  test.faults.add(write);
  await submit(side).click();
  await Promise.race([side.getByRole("alert").first().waitFor(), dialog(test.page).waitFor()]);
  assert.deepEqual(changes(test), [{ granted: false }]);
  assert.equal(published(test).length, 0);
  assert.equal(await recommend(side).isChecked(), false);
  test.faults.delete(write);
  await submit(side).click();
  await dialog(test.page).waitFor();
  assert.deepEqual(
    attempts(test).map((call) => call.verb),
    ["PATCH", "PATCH", "POST"],
  );
  assert.deepEqual(changes(test), [{ granted: false }, { granted: false }]);
}

async function quickAfterDecline(test) {
  await open(test);
  const side = await openPanel(test.page);
  await recommend(side).uncheck();
  const chat = await backToChat(test.page);
  assert.equal(await recommend(chat).isChecked(), false);
  test.hold = write;
  const started = test.page.waitForRequest((req) => new URL(req.url()).pathname === "/api" + write);
  await submit(chat).click();
  await started;
  assert(await submit(chat).isDisabled());
  assert(await recommend(chat).isDisabled());
  assert.equal(published(test).length, 0);
  test.resume();
  await dialog(test.page).waitFor();
  assert.deepEqual(
    attempts(test).map((call) => call.verb),
    ["PATCH", "POST"],
  );
  assert.deepEqual(changes(test), [{ granted: false }]);
}

async function oldDecline(test) {
  await open(test, { previous: revoked, number: 3 });
  const side = await openPanel(test.page);
  assert.equal(await recommend(side).isChecked(), false);
  test.faults.add(publish);
  await submit(side).click();
  await side.getByRole("alert").filter({ hasText: "模拟服务繁忙" }).waitFor();
  assert.equal(await recommend(side).isChecked(), false);
  test.faults.delete(publish);
  const chat = await backToChat(test.page);
  assert.equal(await recommend(chat).isChecked(), false);
  await submit(chat).click();
  await dialog(test.page).waitFor();
  assert.deepEqual(changes(test), []);
  assert.equal(published(test).length, 2);
}

async function unavailable(test) {
  test.faults.add(read);
  await open(test, { previous: revoked });
  const chat = quick(test.page);
  const retry = chat.getByRole("button", { name: "重新读取推荐设置" });
  await retry.waitFor();
  assert(await submit(chat).isDisabled());
  assert.equal(await recommend(chat).count(), 0);
  assert.deepEqual(attempts(test), []);
  test.faults.delete(read);
  await retry.click();
  await recommend(chat).waitFor();
  assert.equal(await recommend(chat).isChecked(), false);
  await submit(chat).click();
  await dialog(test.page).waitFor();
  assert.deepEqual(changes(test), []);
}

async function explicitEnable(test) {
  await open(test, { previous: revoked, number: 2 });
  const chat = quick(test.page);
  test.faults.add(write);
  await recommend(chat).check();
  const retry = chat.getByRole("button", { name: "重新保存推荐设置" });
  await retry.waitFor();
  assert(await submit(chat).isDisabled());
  test.faults.delete(write);
  await retry.click();
  await retry.waitFor({ state: "hidden" });
  const side = await openPanel(test.page);
  assert(await recommend(side).isChecked());
  await submit(side).click();
  await dialog(test.page).waitFor();
  const yes = { granted: true, policy_version: "current" };
  assert.deepEqual(changes(test), [yes, yes]);
  assert.equal(published(test).length, 1);
}

async function alreadyPublishedWithoutRecord(test) {
  await open(test, { number: 2 });
  const chat = quick(test.page);
  await recommend(chat).waitFor();
  assert.equal(await recommend(chat).isChecked(), false);
  await submit(chat).click();
  await dialog(test.page).waitFor();
  assert.deepEqual(changes(test), [{ granted: false }]);
}

async function untouchedDefault(test) {
  await open(test);
  const chat = quick(test.page);
  await recommend(chat).waitFor();
  assert(await recommend(chat).isChecked());
  // 页面打开后本人可能已在另一端关闭推荐，未动过的默认勾选不应覆盖服务端选择。
  test.data[read].consents = [revoked];
  await submit(chat).click();
  await dialog(test.page).waitFor();
  assert.deepEqual(changes(test), []);
}

async function retryPublicationOnly(test) {
  await open(test);
  const chat = quick(test.page);
  await recommend(chat).uncheck();
  test.faults.add(publish);
  await submit(chat).click();
  await test.page
    .getByText(/模拟服务繁忙/)
    .first()
    .waitFor();
  assert.equal(await recommend(chat).isChecked(), false);
  test.faults.delete(publish);
  const side = await openPanel(test.page);
  await submit(side).click();
  await dialog(test.page).waitFor();
  assert.deepEqual(
    attempts(test).map((call) => call.verb),
    ["PATCH", "POST", "POST"],
  );
  assert.deepEqual(changes(test), [{ granted: false }]);
  const [fromChat, fromPanel] = published(test);
  assert.deepEqual(JSON.parse(fromChat.body), JSON.parse(fromPanel.body));
}

async function lostConnection(test) {
  await open(test, { previous: { ...revoked, revokedAt: null }, number: 4 });
  const chat = quick(test.page);
  const sent = [];
  await test.page.route(
    origin + "/api" + write,
    (route) => {
      sent.push(route.request().postDataJSON());
      return route.abort("connectionfailed");
    },
    { times: 1 },
  );
  await recommend(chat).uncheck();
  await chat
    .getByText(/网络连接失败/)
    .first()
    .waitFor();
  assert(await submit(chat).isDisabled());
  assert.deepEqual(sent, [{ granted: false }]);
  assert.equal(published(test).length, 0);
  const retry = chat.getByRole("button", { name: "重新保存推荐设置" });
  await retry.click();
  await retry.waitFor({ state: "hidden" });
  const side = await openPanel(test.page);
  assert.equal(await recommend(side).isChecked(), false);
  await submit(side).click();
  await dialog(test.page).waitFor();
  assert.deepEqual(changes(test), [{ granted: false }]);
  assert.equal(published(test).length, 1);
}

const cases = [
  lostConnection,
  retryPublicationOnly,
  firstDecline,
  quickAfterDecline,
  oldDecline,
  unavailable,
  explicitEnable,
  alreadyPublishedWithoutRecord,
  untouchedDefault,
];
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  headless: true,
});
try {
  for (const width of [390, 1440]) {
    for (const run of cases) {
      const test = await setup(browser, { width, height: width === 390 ? 844 : 900 });
      try {
        await run(test);
        assert(!test.calls.some((call) => call.key.endsWith("/turns")));
        for (const request of published(test)) {
          const body = JSON.parse(request.body);
          assert.match(
            body.request_id,
            /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
          );
          assert.deepEqual(body, {
            public_page: false,
            draft_version: test.data[draft].draft_version,
            request_id: body.request_id,
          });
        }
        console.info(width, run.name, "ok");
      } finally {
        await finish(test);
      }
    }
  }
} finally {
  await browser.close();
}
