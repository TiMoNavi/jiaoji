import assert from "node:assert/strict";

export const button = (root, name) => root.getByRole("button", { name, exact: true });
export const dialog = (page, name) => page.getByRole("dialog", { name, exact: true });
export const studio = (page) => page.locator(".iv-studio");
export const stage = (page, step) => page.locator('[data-interview-step="' + step + '"]');
export const home = (c) => c.state.hack.home;
export const route = (c, path) => path + "?event=" + c.state.hack.id;
export const journal = (c) => (c.state.profiles ??= { pictures: {}, calls: {} });

export async function enter(c, role, path = home(c)) {
  const page = await c.login(role, path);
  await page.bringToFront();
  const who = await c.read(role, "/api/me");
  assert(who.display_name === c.names[role], "登录人与本轮演练角色不符");
  return page;
}

export async function review(c, role = "maker") {
  const page = await enter(c, role, route(c, "/chat") + "&step=review");
  await stage(page, "review").locator(".iv-review").waitFor();
  return page;
}

export function draft(c, role) {
  return c.read(role, "/api/me/profile/draft?event_id=" + c.state.hack.id);
}

export async function center(target) {
  await target.waitFor();
  await target.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
}

export async function shot(c, role, id, caption, target) {
  if (journal(c).pictures[id]) return;
  if (target) await center(target);
  await c.shot(role, id, caption);
  journal(c).pictures[id] = true;
  await c.save();
}

export async function mark(c, name, value = true) {
  journal(c)[name] = value;
  await c.save();
}

// 先落盘，再点可能启动模型的按钮。进程中断后不自动重发。
export async function reserve(c, id) {
  assert(c.ai === true, id + " 需要由主代理在模型费用额度内运行");
  const calls = journal(c).calls;
  assert(!calls[id], id + " 已开始过，先核对已有结果，不能重复调用");
  calls[id] = "started";
  await c.save();
}

export async function finish(c, id, status) {
  journal(c).calls[id] = status;
  await c.save();
}

export async function assertMatch(c, role, enabled) {
  const { consents } = await c.read(role, "/api/account/consents");
  const granted = consents.some((row) => row.purpose === "match" && row.revokedAt === null);
  assert.equal(granted, enabled, "推荐授权没有按本人选择保存");
}
