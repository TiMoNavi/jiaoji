import { closeSubmitted } from "./invitation-progress.mjs";
import { checkContactRetry, contactFixture, fillRegistrationContact } from "./registration.mjs";
import { eventId, activityId } from "./fixtures.mjs";
import { origin } from "./backend.mjs";
import { attachSample, overview, base } from "./enrollment-backend.mjs";
import { button, step, choose, field, preview, invitationReady } from "./creation-flow.mjs";
import { checkTab, openTab } from "./organizer-navigation.mjs";
import { configureMember, entered, outside } from "./member-home.mjs";
import assert from "node:assert/strict";

const action = (page, name) => page.getByRole("button", { name, exact: true }).first();
const says = async (page, text) =>
  page.getByText(text, { exact: false }).first().waitFor({ state: "visible" });

async function register(test) {
  const { page, calls } = test;
  const writes = await contactFixture(test, origin, true);
  const next = action(page, "下一步");
  assert(await next.isDisabled());
  await page.getByPlaceholder("名字或昵称").fill("林禾");
  await next.click();
  await fillRegistrationContact(page);
  const finish = action(page, "完成注册");
  await finish.waitFor();
  assert(await finish.isDisabled());
  const agreements = page.locator('input[type="checkbox"]');
  await agreements.nth(1).waitFor({ state: "attached" });
  for (let i = 0; i < 2; i++) await agreements.nth(i).check({ force: true });
  await finish.click();
  await checkContactRetry(page);
  await page.waitForURL("**/events");
  assert.deepEqual(writes, ["POST", "GET"]);
  const requests = calls.filter((c) => c.key === "/auth/register");
  assert.equal(requests.length, 1);
  assert.equal(JSON.parse(requests[0].body).display_name, "林禾");
}
async function join(test) {
  const { page, calls } = test;
  await action(page, "申请参加").click();
  const confirm = page.getByRole("dialog", { name: "报名参加" });
  await says(confirm, "由主办方审核");
  assert(!calls.some((c) => c.key.endsWith("/join")));
  await button(confirm, "申请参加").click();
  await says(page, "申请已提交");
  assert.equal(calls.filter((c) => c.key.endsWith("/join") && c.verb === "POST").length, 1);
  await page
    .context()
    .addCookies([{ name: "jiaoji_session", value: "example-pending", url: origin }]);
  await closeSubmitted(page);
  await says(page, "待审核 · 查看申请");
  await outside(test);
}
async function create({ page }) {
  const sample = await attachSample(page);
  sample.overview = overview(true, [], []);
  const form = await step(page, 1);
  await choose(form, "休闲局", "谁都能来");
  await button(form, "下一步").click();
  await step(page, 2);
  await field(form, "活动叫什么").fill("河岸创作夜");
  await form
    .locator(".ce-field")
    .filter({ hasText: "什么时候" })
    .getByRole("button", { name: "还没定" })
    .click();
  await button(form, "线上").click();
  await preview(page, "河岸创作夜", "报名");
  assert(!sample.sent.some((c) => c.req.startsWith("POST ")));
  await button(form, "发布").click();
  await form.getByRole("heading", { name: "发布好了" }).waitFor();
  const manage = await invitationReady(page, "/organizer/new/form", sample.event, "报名");
  const writes = sample.sent.filter((c) => c.req.startsWith("POST "));
  assert.deepEqual(
    writes.map((c) => c.req),
    ["POST /events", "POST " + base + "/publish"],
  );
  const { title, time_pending, untimed, description } = writes[0].body;
  assert.deepEqual([title, time_pending, untimed, description], ["河岸创作夜", true, false, ""]);
  await manage.click();
  await page.waitForURL(`**/organizer/${eventId}`);
  await checkTab(page, "首页");
  await says(page, "报名中");
}
async function sendMessage({ page, calls }, module) {
  const field = page.locator('textarea:visible, [aria-label="输入框"]:visible').first();
  const count = calls.filter((c) => c.key.endsWith("/turns")).length;
  await field.fill("一起画一张地图");
  await action(page, "发送").click();
  await page.waitForFunction(
    (n) => document.body.innerText.split("你做过的地图").length > n + 1,
    count,
  );
  const sends = calls.filter((c) => c.key.endsWith("/turns"));
  assert.equal(sends.length, count + 1);
  const last = JSON.parse(sends.at(-1).body);
  assert.equal(last.module, module);
  assert.equal(last.text, "一起画一张地图");
}
async function interview(test) {
  assert(!test.calls.some(({ key }) => key.endsWith("/turns")));
  await action(test.page, "让小云来访谈").click();
  await says(test.page, "先聊聊你做过的地图");
  await sendMessage(test, "profile");
}
async function openLogin({ page, calls }) {
  await page.goto(`${origin}/login?return_to=%2Fevents`, { waitUntil: "commit" });
  await page.waitForURL("**/api/auth/login?**");
  assert.equal(calls.at(-1).query, "?return_to=%2Fevents");
}
async function forward({ page, resume }) {
  resume();
  await page.waitForURL("**/events");
  await says(page, "有邀请码");
}
async function inviteLookup({ page }) {
  await page.getByLabel("邀请码", { exact: true }).fill("MAP234");
  await action(page, "查看").click();
  await page.waitForURL("**/e/MAP234");
}
async function inspectEvent({ page }) {
  await checkTab(page, "首页");
  await openTab(page, "报名的人");
  await says(page.locator("#event-members"), "体验者19");
  await openTab(page, "设置");
  await page.locator('a[href="#event-invite"]').click();
  const poster = page.locator(".org-poster");
  await poster.getByRole("button", { name: "海报与二维码" }).click();
  const dialog = page.getByRole("dialog", { name: "活动海报" });
  await dialog.getByRole("link", { name: "下载图片" }).waitFor();
  await dialog.locator("img").evaluate((image) => image.decode());
  assert.equal(await dialog.locator("img").evaluate((img) => img.naturalWidth), 1080);
  await page.keyboard.press("Escape");
}
async function screen({ page }) {
  await page.locator(".act-screen svg").waitFor();
  await says(page, "1 / 18");
  await page.getByText("返回管理页").click();
  await page.waitForURL(`**/organizer/${eventId}`);
}
async function scan(test) {
  const { page, calls } = test;
  const act = calls.find((c) => c.key.endsWith("/actions"));
  assert.equal(act.verb, "POST");
  assert.equal(JSON.parse(act.body).input.token, "entry");
  await configureMember(test, () => true);
  await page
    .context()
    .addCookies([{ name: "jiaoji_session", value: "example-active", url: origin }]);
  await page.getByText("进入活动主页").click();
  await page.waitForURL("**/e/MAP234");
  await entered(test);
}
async function inbox({ page }) {
  await page.getByText("发出的", { exact: true }).first().click();
  await says(page, "还没有发出好友申请");
  await page
    .getByRole("button", { name: /收到的/ })
    .first()
    .click();
  await says(page, "一起画路线图吗");
}
async function discovery({ page, calls }) {
  assert(!calls.some(({ key }) => key.startsWith("/match/")));
  await page.getByRole("link", { name: "去完善画像" }).click();
  await page.waitForURL(
    (url) => url.pathname === "/chat" && url.searchParams.get("event") === eventId,
  );
  const query = new URL(page.url()).searchParams;
  assert.equal(query.get("from"), "find");
  assert.equal(query.get("via"), "discover");
}

async function home({ page }) {
  const link = page.locator("a[href='/go']:visible").first();
  await link.click();
  await page.waitForURL("**/events");
  await says(page, "有邀请码");
}
async function personal({ page }) {
  await action(page, "编辑资料").click();
  await page.locator("input:visible").first().waitFor();
}
async function published({ page }) {
  await says(page, "用地图记录街巷");
  await action(page, "想认识").waitFor();
  await page.getByText("制作我的画像").click();
  await page.waitForURL("**/start");
}
async function readPolicy({ page }) {
  const end = page.locator("article h2").last();
  await end.scrollIntoViewIfNeeded();
  assert((await page.locator("article h2").count()) >= 5);
}
async function terms({ page }) {
  await page.locator('a[href="/privacy"]').first().click();
  await page.waitForURL("**/privacy");
}
async function start({ page }) {
  await action(page, "开始").click();
  await page.waitForFunction(() => !document.body.innerText.includes("欢迎来到交集"));
}

export const cases = [
  ["home", "/", "跳到正文", home],
  ["terms", "/terms", "交集服务条款", terms],
  ["privacy", "/privacy", "交集隐私政策", readPolicy],
  ["login", "/login?return_to=%2Fevents", "正在前往交集登录", openLogin, "login"],
  ["register", "/register", "大家怎么称呼你", register],
  ["go", "/go", "正在进入", forward, "/account/me"],
  ["start", "/start", "欢迎来到交集", start],
  ["events", "/events", "有邀请码", inviteLookup],
  ["invite", "/e/MAP234", "河岸创作夜", join],
  ["host", "/organizer/new/chat", "直接填表", (t) => sendMessage(t, "event")],
  ["form", "/organizer/new/form", "办什么活动", create],
  ["manage", `/organizer/${eventId}`, "报名的人", inspectEvent],
  ["gate", `/organizer/${eventId}/checkin/${activityId}`, "东门签到", screen],
  [
    "scan",
    `/checkin?event=${eventId}&activity=${activityId}&t=entry&code=MAP234`,
    "签到成功",
    scan,
  ],
  ["chat", "/chat", "让小云来访谈", interview],
  ["discover", `/discover?event=${eventId}&via=discover`, "先发布画像，再用推荐", discovery],
  ["find", "/find", "活动助手", (t) => sendMessage(t, "people")],
  ["inbox", "/inbox", "一起画路线图吗", inbox],
  ["me", "/me", "主页未发布", personal],
  ["published", "/p/shiori", "知遥", published],
];
