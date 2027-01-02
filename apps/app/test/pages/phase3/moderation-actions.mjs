import assert from "node:assert/strict";
import { origin } from "./backend.mjs";
import { checkTab, openTab } from "../organizer-navigation.mjs";
import { names } from "./moderation-fixtures.mjs";

const button = (zone, name) => zone.getByRole("button", { name, exact: true });
const panel = (page) => page.locator("#event-moderation");
const row = (zone, kind) =>
  zone.locator(".pz-mod-list li").filter({ hasText: names[kind] + " · " });
const confirm = (dialog) => button(dialog, "确认处理并通知举报人");
const choice = (hide) => (hide ? "撤下内容" : "保留内容");
const hostUrl = (state) => origin + "/organizer/" + state.host.event.id + "#event-moderation";

async function enter({ page, state, picture }) {
  await page.goto(hostUrl(state));
  await checkTab(page, "设置");
  await panel(page).waitFor();
  await openTab(page, "设置");
  const link = page.locator('a[href="#event-moderation"]');
  assert.match(await link.innerText(), /举报处理/);
  await link.click();
  const zone = panel(page);
  await button(row(zone, "post"), "核查").waitFor();
  assert.equal(await button(zone, "核查").count(), 3);
  assert.equal(await zone.locator('[data-status="pending"]').count(), 3);
  if (!state.reverse) await picture("queue", zone);
}

async function inspect({ page, state }, kind, hide) {
  await button(row(panel(page), kind), "核查").click();
  const dialog = page.getByRole("dialog", { name: "核查" + names[kind], exact: true });
  await dialog.locator(".pz-mod-original").waitFor();
  const target = state.targets[kind];
  const original = await dialog.locator(".pz-mod-original").innerText();
  assert(original.includes(target.body ?? target.recruiting ?? target.summary));
  assert(!original.includes(state.targets.post.author.display_name));
  assert(!original.includes(state.targets.team.members[0].display_name));
  assert(!original.includes(state.participant.member["/api/account/me"].display_name));
  assert.equal(await confirm(dialog).isEnabled(), false);
  await dialog.getByLabel(choice(hide), { exact: true }).check();
  return dialog;
}

async function interruption(ctx) {
  const { page, state, picture } = ctx;
  const dialog = await inspect(ctx, "post", true);
  state.outage = "before";
  await confirm(dialog).click();
  await dialog.getByRole("alert").filter({ hasText: "暂时无法确认处理结果" }).waitFor();
  assert.deepEqual(state.saved, []);
  assert.equal(state.notices.length, 0);
  assert.equal(state.writes.length, 1);
  assert(
    state.reads.some(
      (read) => read.kind === "post" && read.status === "pending" && read.attempts === 1,
    ),
  );
  assert.equal(await confirm(dialog).count(), 0);
  await picture("interrupted", dialog);
  await button(dialog, "返回列表").click();
  await button(panel(page), "刷新").click();
  await button(row(panel(page), "post"), "核查").waitFor();
  assert.equal(state.writes.length, 1);
}

async function revoke(ctx) {
  const { page, state, picture } = ctx;
  const zone = panel(page);
  const dialog = await inspect(ctx, "project", true);
  const attempts = state.writes.length;
  state.revoked = true;
  await confirm(dialog).click();
  await zone.getByRole("alert").filter({ hasText: "管理权限已变更" }).waitFor();
  assert.equal(await zone.locator(".pz-mod-list,.pz-mod-original,dialog[open]").count(), 0);
  assert.equal(state.writes.length, attempts);
  await picture("permission-changed", zone);
  state.revoked = false;
  await button(zone, "重试").click();
  await button(row(zone, "project"), "核查").waitFor();
}

async function reviseTeam({ state, picture }, dialog) {
  const attempts = state.writes.length;
  state.targets.team.recruiting = "欢迎喜欢折纸的人一起调试传感器，集合点换到二楼。";
  await confirm(dialog).click();
  await dialog.getByRole("alert").filter({ hasText: "原内容有变化" }).waitFor();
  await dialog.getByText(/集合点换到二楼/).waitFor();
  assert.equal(await confirm(dialog).isEnabled(), false);
  assert.equal(state.writes.length, attempts);
  await picture("recheck", dialog);
  await dialog.getByLabel(choice(false), { exact: true }).check();
}

async function decide(ctx, kind) {
  const { page, state, picture } = ctx;
  const hide = state.reverse ? kind === "team" : kind !== "team";
  const dialog = await inspect(ctx, kind, hide);
  if (!state.reverse && kind === "team") await reviseTeam(ctx, dialog);
  const recovery = state.reverse && kind === "project";
  if (recovery) state.outage = "after";
  const attempts = state.writes.length;
  const count = state.notices.length;
  await picture(kind + (hide ? "-hide" : "-keep"), dialog);
  await confirm(dialog).click();
  await dialog.waitFor({ state: "hidden" });
  const status = hide ? "hidden" : "kept";
  await row(panel(page), kind)
    .locator('[data-status="' + status + '"]')
    .waitFor();
  await panel(page).getByRole("status").filter({ hasText: "处理结果将通过站内通知送达" }).waitFor();
  assert.equal(state.writes.length, attempts + 1);
  assert.equal(state.notices.length, count + 1);
  assert.deepEqual(state.saved.at(-1), { target: kind, status });
  if (recovery)
    assert(
      state.reads.some(
        (item) => item.kind === kind && item.status === status && item.attempts === attempts + 1,
      ),
    );
}

export async function hostFlow(ctx) {
  const { state, page, picture } = ctx;
  await enter(ctx);
  if (!state.reverse) await interruption(ctx);
  await decide(ctx, "post");
  await decide(ctx, "team");
  if (!state.reverse) await revoke(ctx);
  await decide(ctx, "project");
  await button(panel(page), "刷新").click();
  await row(panel(page), "post").waitFor();
  assert.equal(await button(panel(page), "核查").count(), 0);
  assert.equal(await panel(page).locator(".pz-mod-list li").count(), 3);
  assert.equal(state.notices.length, 3);
  await picture(state.reverse ? "recovered" : "decisions", panel(page));
}

async function myReports({ page, state, picture }) {
  await page.goto(origin + state.participant.event.route + "#plaza");
  const plaza = page.locator(".pz");
  await plaza.getByText("广场还没有人说话").waitFor();
  assert.equal(await plaza.getByText(state.targets.post.body, { exact: true }).count(), 0);
  await button(plaza, "我的举报").click();
  const history = page.getByRole("dialog", { name: "我的举报", exact: true });
  for (const item of state.rows) {
    const match = row(history, item.target_kind);
    await match.locator('[data-status="' + item.status + '"]').waitFor();
  }
  assert.equal(await button(history, "核查").count(), 0);
  assert.equal(await history.locator(".pz-mod-original").count(), 0);
  assert.equal(await history.locator(".pz-mod-list li").count(), state.rows.length);
  await picture("my-results", history);
  await button(history, "返回广场").click();
  await history.waitFor({ state: "hidden" });
}

async function notifications({ page, state, picture }) {
  await page.goto(origin + state.participant.event.route + "#news");
  const center = page.locator(".mh-news-center");
  await center.getByText("3 条未读", { exact: true }).waitFor();
  const entries = center.locator(".mh-news-item");
  assert.equal(await entries.count(), 3);
  for (const [index, notice] of state.notices.entries()) {
    const report = state.rows.find((row) => row.id === notice.target.target_id);
    const outcome = report.status === "hidden" ? "撤下" : "保留";
    const kind = report.target_kind;
    const title = kind === "project" ? "作品" : names[kind];
    await entries.nth(index).click();
    await center
      .getByText("主办方已" + outcome + "你举报的" + title + "。", { exact: true })
      .waitFor();
    await page.locator('.mh-news-center[aria-busy="false"]').waitFor();
    assert(notice.item.read_at);
    if (kind === "team") await picture("result-kept", center);
    if (kind === "post") await picture("result-hidden", center);
  }
  await center.getByText("全部已读", { exact: true }).waitFor();
  assert.equal(await center.locator(".mh-news-unread").count(), 0);
}

export async function reporterFlow(ctx) {
  const { page, state, picture } = ctx;
  const attempts = state.writes.length;
  await myReports(ctx);
  await notifications(ctx);
  await page.goto(hostUrl(state));
  const denied = page.getByText("活动不存在或你没有管理权限", { exact: true });
  await denied.waitFor();
  assert.equal(await panel(page).count(), 0);
  assert.equal(state.writes.length, attempts);
  assert(!state.reads.some((item) => item.role === "member" && item.scope === "manage"));
  await picture("member-denied", denied);
}
