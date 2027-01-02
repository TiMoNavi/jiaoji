// 复用本机 /chat 和虚构会话。页面的所有 API 由 backend.mjs 回放，不调用真实模型。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { setup, origin, finish } from "./backend.mjs";
import { date, me } from "./fixtures.mjs";
import { prepareFilledProfile, previewPanel, stageOf } from "./phase3/wizard.mjs";

const read = "/account/consents";
const write = read + "/match";
const publish = "/me/profile/publish";
const draft = "/me/profile/draft";
const preview = (page) => page.getByRole("region", { name: "预览与发布" });
const recommend = (scope) => scope.getByRole("checkbox", { name: /允许同场的人用 AI/ });
const submit = (scope) => scope.getByRole("button", { name: "确认并发布", exact: true });
const dialog = (page) => page.getByRole("dialog", { name: "发布好了" });
const attempts = (test) => test.calls.filter((item) => item.key === write || item.key === publish);
const changes = (test) =>
  attempts(test)
    .filter((item) => item.key === write)
    .map((item) => JSON.parse(item.body));
const published = (test) => attempts(test).filter((item) => item.key === publish);
const revoked = { purpose: "match", policyVersion: "previous", revokedAt: date };
const decline = { owner_id: me.id, granted: false };

async function open(test, { previous, number = null } = {}) {
  const { page, data } = test;
  await prepareFilledProfile(test);
  data[read] = {
    owner_id: me.id,
    consents: previous ? [previous] : [],
    policy_versions: { match: "current" },
  };
  data[draft] = { ...data[draft], published_no: number };
  test.saveConsent = ({ owner_id, granted }) => {
    assert.equal(owner_id, data["/account/me"].id);
    assert.equal(owner_id, data[read].owner_id);
    assert.equal(typeof granted, "boolean");
    const policyVersion = data[read].policy_versions.match;
    const other = data[read].consents.filter((item) => item.purpose !== "match");
    data[read].consents = [
      ...other,
      { purpose: "match", policyVersion, revokedAt: granted ? null : date },
    ];
  };
  data[publish] = {
    ...data[draft],
    published_no: (number ?? 0) + 1,
    public_page: false,
    public_profile: null,
  };
  await page.goto(origin + "/chat?step=review");
  await previewPanel(page);
}

async function readCard(page) {
  const panel = preview(page);
  await panel.getByRole("button", { name: "卡片", exact: true }).click();
  await panel.getByRole("article", { name: "卡片预览" }).waitFor();
  await recommend(panel).waitFor();
  return panel;
}

async function revisitPreview(page) {
  await stageOf(page, "preview").getByRole("button", { name: "返回", exact: true }).click();
  const panel = await previewPanel(page);
  await recommend(panel).waitFor();
  return panel;
}

async function firstDecline(test) {
  await open(test);
  const card = await readCard(test.page);
  assert(await recommend(card).isChecked());
  await recommend(card).uncheck();
  assert.deepEqual(attempts(test), []);
  test.faults.add(write);
  await submit(card).click();
  await Promise.race([card.getByRole("alert").first().waitFor(), dialog(test.page).waitFor()]);
  assert.deepEqual(changes(test), [decline]);
  assert.equal(published(test).length, 0);
  assert.equal(await recommend(card).isChecked(), false);
  test.faults.delete(write);
  await submit(card).click();
  await dialog(test.page).waitFor();
  assert.deepEqual(
    attempts(test).map((call) => call.verb),
    ["PATCH", "PATCH", "POST"],
  );
  assert.deepEqual(changes(test), [decline, decline]);
}

async function revisitAfterDecline(test) {
  await open(test);
  const card = await readCard(test.page);
  await recommend(card).uncheck();
  const view = await revisitPreview(test.page);
  assert.equal(await recommend(view).isChecked(), false);
  test.hold = write;
  const started = test.page.waitForRequest((req) => new URL(req.url()).pathname === "/api" + write);
  await submit(view).click();
  await started;
  const pending = view.getByRole("button", { name: "正在发布…", exact: true });
  assert(await pending.isDisabled());
  assert(await recommend(view).isDisabled());
  assert.equal(published(test).length, 0);
  test.resume();
  await dialog(test.page).waitFor();
  assert.deepEqual(
    attempts(test).map((call) => call.verb),
    ["PATCH", "POST"],
  );
  assert.deepEqual(changes(test), [decline]);
}

async function oldDecline(test) {
  await open(test, { previous: revoked, number: 3 });
  const card = await readCard(test.page);
  assert.equal(await recommend(card).isChecked(), false);
  test.faults.add(publish);
  await submit(card).click();
  await card.getByRole("alert").filter({ hasText: "模拟服务繁忙" }).waitFor();
  assert.equal(await recommend(card).isChecked(), false);
  test.faults.delete(publish);
  const view = await revisitPreview(test.page);
  assert.equal(await recommend(view).isChecked(), false);
  await submit(view).click();
  await dialog(test.page).waitFor();
  assert.deepEqual(changes(test), []);
  assert.equal(published(test).length, 2);
}

async function unavailable(test) {
  test.faults.add(read);
  await open(test, { previous: revoked });
  const view = preview(test.page);
  const retry = view.getByRole("button", { name: "重新读取推荐设置" });
  await retry.waitFor();
  assert(await submit(view).isDisabled());
  assert.equal(await recommend(view).count(), 0);
  assert.deepEqual(attempts(test), []);
  test.faults.delete(read);
  await retry.click();
  await recommend(view).waitFor();
  assert.equal(await recommend(view).isChecked(), false);
  await submit(view).click();
  await dialog(test.page).waitFor();
  assert.deepEqual(changes(test), []);
}

async function explicitEnable(test) {
  await open(test, { previous: revoked, number: 2 });
  const view = preview(test.page);
  test.faults.add(write);
  await recommend(view).check();
  const retry = view.getByRole("button", { name: "重新保存推荐设置" });
  await retry.waitFor();
  assert(await submit(view).isDisabled());
  test.faults.delete(write);
  await retry.click();
  await retry.waitFor({ state: "hidden" });
  const card = await readCard(test.page);
  assert(await recommend(card).isChecked());
  await submit(card).click();
  await dialog(test.page).waitFor();
  const yes = { owner_id: me.id, granted: true, policy_version: "current" };
  assert.deepEqual(changes(test), [yes, yes]);
  assert.equal(published(test).length, 1);
}

async function alreadyPublishedWithoutRecord(test) {
  await open(test, { number: 2 });
  const view = preview(test.page);
  await recommend(view).waitFor();
  assert.equal(await recommend(view).isChecked(), false);
  await submit(view).click();
  await dialog(test.page).waitFor();
  assert.deepEqual(changes(test), [decline]);
}

async function untouchedDefault(test) {
  await open(test);
  const view = preview(test.page);
  await recommend(view).waitFor();
  assert(await recommend(view).isChecked());
  // 页面打开后本人可能已在另一端关闭推荐，未动过的默认勾选不应覆盖服务端选择。
  test.data[read].consents = [revoked];
  await submit(view).click();
  await dialog(test.page).waitFor();
  assert.deepEqual(changes(test), []);
}

async function retryPublicationOnly(test) {
  await open(test);
  const view = preview(test.page);
  await recommend(view).uncheck();
  test.faults.add(publish);
  await submit(view).click();
  await test.page
    .getByText(/模拟服务繁忙/)
    .first()
    .waitFor();
  assert.equal(await recommend(view).isChecked(), false);
  test.faults.delete(publish);
  const card = await readCard(test.page);
  await submit(card).click();
  await dialog(test.page).waitFor();
  assert.deepEqual(
    attempts(test).map((call) => call.verb),
    ["PATCH", "POST", "POST"],
  );
  assert.deepEqual(changes(test), [decline]);
  const [firstTry, retry] = published(test);
  assert.deepEqual(JSON.parse(firstTry.body), JSON.parse(retry.body));
}

async function lostConnection(test) {
  await open(test, { previous: { ...revoked, revokedAt: null }, number: 4 });
  const view = preview(test.page);
  const sent = [];
  await test.page.route(
    origin + "/api" + write,
    (route) => {
      sent.push(route.request().postDataJSON());
      return route.abort("connectionfailed");
    },
    { times: 1 },
  );
  await recommend(view).uncheck();
  await view
    .getByText(/网络连接失败/)
    .first()
    .waitFor();
  assert(await submit(view).isDisabled());
  assert.deepEqual(sent, [decline]);
  assert.equal(published(test).length, 0);
  const retry = view.getByRole("button", { name: "重新保存推荐设置" });
  await retry.click();
  await retry.waitFor({ state: "hidden" });
  const card = await readCard(test.page);
  assert.equal(await recommend(card).isChecked(), false);
  await submit(card).click();
  await dialog(test.page).waitFor();
  assert.deepEqual(changes(test), [decline]);
  assert.equal(published(test).length, 1);
}

const cases = [
  lostConnection,
  retryPublicationOnly,
  firstDecline,
  revisitAfterDecline,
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
            owner_id: me.id,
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
