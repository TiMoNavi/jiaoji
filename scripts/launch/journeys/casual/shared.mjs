import assert from "node:assert/strict";

export const button = (scope, name) => scope.getByRole("button", { name, exact: true });
export const text = (scope, value) => scope.getByText(value, { exact: true });
export const guide = (page, event) =>
  page.locator('.mh[data-event-id="' + event.id + '"] .mh-guide');
export const invitation = (c, role, event) => c.read(role, "/api/invites/" + event.code);

export async function capture(c, role, id, caption, target) {
  await target.waitFor();
  await target.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
  await c.shot(role, id, caption);
}

export async function observation(c, id, result, next, gap = "") {
  c.state.incidents ??= {};
  c.state.incidents[id] = { result, next, gap };
  await c.save();
}

export async function home(c, role, event) {
  const data = await c.read(role, "/api/events/" + event.id + "/home");
  assert.equal(data.event_id, event.id);
  return data;
}

export async function manage(c, event, anchor = "overview") {
  const page = await c.login("host", event.manage);
  const nav = page.getByRole("navigation", { name: "活动管理" });
  const tab = nav.locator('a[href="#event-' + anchor + '"]');
  await tab.waitFor();
  if ((await tab.getAttribute("aria-current")) !== "page") await tab.click();
  await nav.locator('a[aria-current="page"][href="#event-' + anchor + '"]').waitFor();
  return page;
}

export async function participants(c, event, roles, id) {
  const page = await manage(c, event, "members");
  const list = page.locator("#event-members");
  await list.locator(".attendee-tabs button").filter({ hasText: "已报名" }).click();
  const rows = list.locator('tr[data-state="active"]');
  for (const role of roles) await rows.filter({ hasText: c.names[role] }).waitFor();
  assert.equal(await rows.count(), roles.length, "主办方看到的报名人数不符");
  const names = roles.map((role) => c.names[role]).join("、");
  await capture(c, "host", id, "打开已报名名单，" + names + "各有一条记录", rows.first());
}

// 站内通知经异步队列派发，送达后才从页面打开，避免把点开页面的时刻当成送达时刻。
export async function waitNotice(c, role, event, kind) {
  const deadline = Date.now() + 30000;
  do {
    const data = await c.read(role, "/api/events/" + event.id + "/notifications");
    const item = data.items.find((entry) => entry.kind === kind);
    if (item) return item;
    await new Promise((resolve) => setTimeout(resolve, 750));
  } while (Date.now() < deadline);
  throw new Error("收件人没有收到本场通知：" + kind);
}
