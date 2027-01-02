import assert from "node:assert/strict";
import { button, capture, guide, invitation } from "./shared.mjs";

const trips = {
  outing: {
    prefix: "07",
    title: "河岸散步局",
    location: "南桥下游，白色里程牌旁",
    description: "沿着河堤慢慢走到旧码头，带上水，路上轮流分享一件最近的小事。",
  },
  incident: {
    prefix: "08",
    title: "北岸观鸟晨行",
    location: "北岸湿地公园西门",
    description: "沿木栈道找水鸟。有望远镜可以带上，第一次来观鸟也欢迎。",
  },
};

async function fillTrip(c, page, trip) {
  const form = page.locator(".ce-flow");
  const type = form.locator(".ce-types").getByRole("button", { name: /^休闲局/ });
  await type.click();
  const selected = form.getByRole("group", { name: "谁能来" }).locator('[aria-pressed="true"] b');
  assert.equal(await selected.innerText(), "谁都能来");
  await capture(c, "host", trip.prefix + "-open", "选休闲局，谁都能来，报名无需审核", selected);
  await button(form, "下一步").click();
  await form.getByLabel("活动叫什么", { exact: true }).fill(trip.title);
  const manual = form.locator("details").filter({ hasText: "不按时间办活动" });
  if ((await manual.getAttribute("open")) === null) await manual.locator("summary").click();
  await manual.getByRole("checkbox", { name: "发布后立即开始，由我手动推进和结束" }).check();
  await form.getByLabel("在哪里", { exact: true }).fill(trip.location);
  await button(form, "不限").click();
  await form.getByPlaceholder("来了能做什么、要带什么").fill(trip.description);
  await capture(c, "host", trip.prefix + "-details", "填好活动地点，选发布后立即开始", manual);
  await button(form, "看看效果").click();
  const preview = form.locator(".ce-cover h3");
  assert.equal(await preview.innerText(), trip.title);
  assert.equal(await form.locator(".ce-join b").innerText(), "报名");
  await capture(c, "host", trip.prefix + "-preview", "预览“" + trip.title + "”的报名页", preview);
  await button(form, "发布").click();
  await form.getByRole("heading", { name: "发布好了" }).waitFor();
  return form;
}

async function issued(c, form, trip) {
  const manage = await form.getByRole("link", { name: "进后台" }).getAttribute("href");
  assert.match(manage, /^\/organizer\/[a-f0-9-]{36}$/iu);
  const id = manage.split("/").at(-1);
  const saved = await c.read("host", "/api/events/" + id);
  assert.equal(saved.info.title, trip.title);
  assert.equal(saved.join_policy, "open");
  assert.equal(saved.info.untimed, true);
  assert.equal(saved.status, "published");
  assert.ok(saved.code);
  const invite = "/e/" + saved.code;
  const message = await form.locator(".ce-message p").innerText();
  assert.ok(message.includes(new URL(invite, c.origin).href), "发布页没有本场邀请链接");
  return { id, code: saved.code, invite, manage, home: invite };
}

export async function openTrip(c, key) {
  const trip = trips[key];
  const existing = c.state[key];
  if (existing) {
    await c.login("host", existing.manage);
    const stored = await c.read("host", "/api/events/" + existing.id);
    assert.equal(stored.info.title, trip.title);
    assert.equal(stored.id, existing.id);
    assert.ok(stored.is_owner);
    return existing;
  }
  const page = await c.login("host", "/organizer/new/form");
  const form = await fillTrip(c, page, trip);
  const event = await issued(c, form, trip);
  c.state[key] = event;
  await c.save();
  await capture(
    c,
    "host",
    trip.prefix + "-published",
    "活动已发布，可以分享邀请",
    form.locator(".ce-done"),
  );
  return event;
}

// 浏览器连续按两次同一个按钮，只观察真实发出的报名请求，不重放请求。
async function submitTwice(c, page, event, submit) {
  const path = "/api/invites/" + event.code + "/join";
  let requests = 0;
  function count(request) {
    if (request.method() === "POST" && new URL(request.url()).pathname === path) requests++;
  }
  page.on("request", count);
  try {
    await submit.dblclick();
    await guide(page, event).waitFor();
  } finally {
    page.off("request", count);
  }
  event.joinRequests = requests;
  await c.save();
}

export async function joinTrip(c, event, role, prefix, twice = false) {
  const page = await c.login(role, event.invite);
  const before = await invitation(c, role, event);
  assert.equal(before.join_policy, "open");
  if (before.viewer?.state !== "active") {
    const start = button(page, "报名");
    await capture(c, role, prefix + "-invite", "打开邀请页，看到可以直接报名", start);
    await start.click();
    const submit = button(page.getByRole("dialog", { name: "报名参加" }), "报名");
    const title = twice ? "在确认页准备连点两次报名" : "在确认页直接报名，不用先填画像";
    await capture(c, role, prefix + "-confirm", title, submit);
    if (twice) await submitTwice(c, page, event, submit);
    else await submit.click();
  }
  await guide(page, event).waitFor();
  const current = await invitation(c, role, event);
  assert.equal(current.viewer?.event_id, event.id);
  assert.equal(current.viewer.state, "active");
  if (twice) assert.ok(Number.isInteger(event.joinRequests), "没记录到这次连点，不能用旧报名代替");
  // 续跑时可能已经散场，保留第一次报名成功时的画面。
  if (before.viewer?.state === "active") return page;
  const title = twice ? "连点报名后进入活动主页" : "报名后直接进场，看到当前活动步骤";
  await capture(c, role, prefix + "-joined", title, guide(page, event));
  return page;
}
