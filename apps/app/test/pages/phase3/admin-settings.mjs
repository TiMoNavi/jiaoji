import assert from "node:assert/strict";
import { openTab } from "../organizer-navigation.mjs";
import { ACTIVITY_BLOCKS, AUTOMATION_ATTEMPT_FEN } from "@jiaoji/schema";
import { button, link, manage } from "./scenes/browser.mjs";
import { accounts } from "./scenes/stage.mjs";
import { submitSample } from "./admin-actions.mjs";
import { sampleKinds } from "./admin-fixtures.mjs";
import {
  choose,
  confirmAction,
  personRow,
  save,
  selected,
  setTimes,
} from "./admin-interactions.mjs";

const title = "触感地图试玩";
const section = (item) => "#event-activity-" + item.id;
const availability = (page, item) =>
  page.locator('.org-availability a[href="' + section(item) + '"]');

async function checkAvailability(ctx, item, expected, selectedItem) {
  const { page } = ctx;
  await openTab(page, "首页");
  await page.locator("#event-setup summary").click();
  const { label, open } = expected;
  const target = availability(page, item).filter({ hasText: label });
  await target.waitFor();
  assert.equal(await target.getAttribute("data-open"), String(open));
  await openTab(page, "现场");
  await choose(ctx, selectedItem);
}

async function presets(ctx) {
  const { state, page, photo } = ctx;
  const { list, agenda } = state.boards;
  await manage(page, section(agenda));
  await selected(ctx, agenda);
  assert.deepEqual(
    list.items.map((item) => item.kind),
    sampleKinds,
  );
  assert.deepEqual(
    await page.locator(".ec-module strong").allTextContents(),
    list.items.map((item) => item.title),
  );
  const connection = page.locator(".console-connection").filter({ hasText: "正在重连" });
  await connection.waitFor({ state: "attached" });
  assert.equal(await connection.isVisible(), page.viewportSize().width === 1440);
  await page.getByRole("status").filter({ hasText: "正在自动重连" }).waitFor();
  await photo("boards", page.locator("#event-activities"), "start");
  await openTab(page, "首页");
  await page.locator("#event-setup summary").click();
  for (const item of list.items)
    assert.equal(await availability(page, item).getAttribute("data-open"), "true");
  await openTab(page, "现场");
  await page.locator('a[href="#event-entries"]').click();
  const order = page.locator("#event-entries .entry-order");
  for (const item of list.items) await order.getByText(item.title, { exact: true }).waitFor();
  await openTab(page, "现场");
  await page.locator("#event-activities").waitFor();
}

async function catalog({ page, state }) {
  const form = page.locator("#event-activities .ec-new");
  const before = state.changes.length;
  await form.locator("summary").click();
  const select = form.getByLabel("类型");
  assert.deepEqual(
    await select.locator("option").evaluateAll((options) => options.map((o) => [o.value, o.text])),
    ACTIVITY_BLOCKS.map(({ kind, title }) => [kind, title]),
  );
  for (const block of ACTIVITY_BLOCKS) {
    if (sampleKinds.includes(block.kind)) continue;
    await select.selectOption(block.kind);
    await button(form, "添加" + block.title).waitFor();
    assert.equal(await form.getByLabel("板块名称").getAttribute("placeholder"), block.title);
    const notice = form.getByRole("status");
    if (block.external) {
      await notice.getByText("这个外部窗口申请以下权限").waitFor();
      assert.equal(await notice.getByRole("listitem").count(), block.external.permissions.length);
      await notice.getByText(/添加后默认关闭.*同意本版权限后才能打开/).waitFor();
    } else if (block.automation) {
      await notice.getByText("仅主办方可发起和查看").waitFor();
      await notice.getByText(/只读取当次手写笔记.*不会自动发布/).waitFor();
      const cost = "每次请求预留 " + AUTOMATION_ATTEMPT_FEN + " 分，重试另计";
      await notice.getByText(cost).waitFor();
      await notice.getByText("共用 " + block.automation.maximumFen + " 分额度").waitFor();
      await notice.getByText(/删除重建也共用。添加后默认关闭/).waitFor();
    } else assert.equal(await notice.count(), 0);
  }
  await form.locator("summary").click();
  assert.equal(state.changes.length, before, "浏览说明不得添加板块或触发起草");
}

async function schedule(ctx) {
  const { state, panel, photo } = ctx;
  const { agenda } = state.boards;
  await choose(ctx, agenda);
  await button(panel, "添加环节").click();
  await panel.getByLabel("环节名称").fill(title);
  await panel.getByLabel("会场（选填）").fill("体验厅");
  await panel.getByLabel("开始时间").fill("2031-09-16T12:00");
  await panel.getByLabel("结束时间（选填）").fill("2031-09-16T14:00");
  await panel.getByLabel("地点（选填）").fill("二楼中庭");
  await panel.getByLabel("主讲人（选填）").fill("叶澄");
  await save(ctx, button(panel, "保存环节"));
  const added = agenda.config.items.find((item) => item.title === title);
  assert.equal(added.starts_at, agenda.config.items[1].starts_at, "允许双会场同时开始");
  await panel.getByText("4 个环节 · 2 个会场").waitFor();
  const row = panel.locator(".ec-sessions > li").filter({ hasText: title });
  await button(row, "编辑环节").click();
  await panel.getByLabel("开始时间").fill("2031-09-16T12:15");
  await save(ctx, button(panel, "保存环节"));
  const revised = agenda.config.items.find((item) => item.id === added.id);
  assert.equal(revised.starts_at, "2031-09-16T04:15:00.000Z");
  await panel.getByLabel("筛选会场").selectOption("体验厅");
  assert.equal(await panel.locator(".ec-sessions > li").count(), 1);
  await photo("sessions", panel, "start");
  await save(ctx, button(row, "设置分场签到"), /触感地图试玩.*单独添加签到板块[\s\S]*手动开放/);
  await selected(ctx, state.gate);
  assert.equal(state.gate.open, false);
  await panel
    .locator("header")
    .getByText(/已关闭/)
    .waitFor();
  assert.equal(await link(panel, "打开签到大屏").count(), 0);
  await checkAvailability(ctx, state.boards.checkin, { label: /^签到$/, open: true }, state.gate);
}

async function gateTiming(ctx) {
  const { state, panel, photo } = ctx;
  const {
    gate,
    boards: { agenda },
  } = state;
  const start = link(panel, "打开签到大屏");
  assert.equal(
    await panel.getByLabel("签到场次").inputValue(),
    agenda.id + ":" + gate.config.item_id,
  );
  await setTimes(ctx, gate, "14:10");
  assert.equal(gate.open, false, "修改时间不能自动开放分场签到");
  await save(ctx, button(panel, "重新开放"));
  assert.equal(gate.open, true);
  await checkAvailability(ctx, state.boards.checkin, { label: "签到 × 2", open: true }, gate);
  await panel
    .locator("header")
    .getByText(/未到开放时间/)
    .waitFor();
  assert.equal(await start.count(), 0);
  await photo("scheduled", panel, "start");
  await setTimes(ctx, gate, "13:00");
  await start.waitFor();
  assert.equal(
    await start.getAttribute("href"),
    "/organizer/" + state.event.home.event_id + "/checkin/" + gate.id,
  );
  await choose(ctx, agenda);
  await panel.locator("summary").filter({ hasText: "重命名或删除板块" }).click();
  assert(await button(panel, "删除板块").isDisabled(), "日程仍关联分场签到时不能删除");
  await panel.getByText(/正在使用这个板块，断开关联后才能删除/).waitFor();
  const row = panel.locator(".ec-sessions > li").filter({ hasText: title });
  assert.equal(await button(row, "删除环节").count(), 0);
  await button(row, "查看签到").click();
  await selected(ctx, gate);
}

async function ownerCorrection(ctx) {
  const { panel, photo, state } = ctx;
  await button(panel, "名单和补签").click();
  const name = accounts.rival.display_name;
  const row = personRow(panel, name);
  await save(ctx, button(row, "补签"), /向晴.*补签/);
  await row.getByText(/创建者补签/).waitFor();
  assert(await panel.getByLabel("签到场次").isDisabled());
  assert.equal(state.gate.data.present.length, 1);
  await photo("owner-checkin", row);
  await save(ctx, button(row, "撤销"), /撤销.*向晴.*签到/);
  assert.equal(state.gate.data.present.length, 0);
  assert.equal(state.boards.checkin.data.present.length, 3);
  await button(panel, "收起名单").click();
}

async function teams(ctx) {
  const { page, panel, photo, state } = ctx;
  const { team } = state.boards;
  await choose(ctx, team);
  await setTimes(ctx, team, null, "14:45");
  await panel.getByLabel("每队最多几人").fill("4");
  await save(ctx, button(panel, "保存人数"));
  assert.equal(team.config.max_size, 4);
  assert.equal(team.config.closes_at, "2031-09-16T06:45:00.000Z");
  await photo("teams", panel, "start");
  await confirmAction(page, button(panel, "解散"), /解散这支队伍/, false);
  await save(ctx, button(panel, "关闭板块"));
  await checkAvailability(ctx, team, { label: "组队", open: false }, team);
  assert(!team.open);
  await save(ctx, button(panel, "重新开放"));
  await checkAvailability(ctx, team, { label: "组队", open: true }, team);
  assert(team.open);
}

async function invalidWindow(ctx) {
  const { page, panel, state } = ctx;
  const count = state.changes.length;
  await panel.locator("summary").filter({ hasText: "开放安排" }).click();
  await panel.getByLabel("开放时间").fill("2031-09-16T13:00");
  await panel.getByLabel("截止时间").fill("2031-09-16T13:00");
  await button(panel, "保存时间").click();
  const warning = page.locator('.ec-response[role="alert"]');
  await warning.getByText("截止时间要晚于开放时间").waitFor();
  await button(warning, "知道了").click();
  assert.equal(state.changes.length, count);
}

async function submissions(ctx) {
  const { state, panel, page, photo } = ctx;
  const { projects, team } = state.boards;
  await choose(ctx, projects);
  await invalidWindow(ctx);
  await setTimes(ctx, projects, "12:45", "14:00");
  const submitBy = panel.getByLabel("提交单位");
  assert.equal(await submitBy.inputValue(), "");
  await save(ctx, () => submitBy.selectOption(team.id));
  assert.equal(await submitBy.inputValue(), team.id);
  await panel.locator("summary").filter({ hasText: "重命名或删除板块" }).click();
  const remove = button(panel, "删除板块");
  assert(await remove.isEnabled(), "比赛改为手动录入名单后可以独立存在");
  await confirmAction(page, remove, /记录、附件.*关闭板块[\s\S]*由你录入参赛名单/, false);
  assert.equal(state.boards.contest.links.entries, projects.id, "取消删除要保留作品来源");
  submitSample(state);
  await page.reload();
  await selected(ctx, projects);
  const [entry] = projects.data.entries;
  await panel.locator(".act-rows li").filter({ hasText: entry.title }).waitFor();
  assert(await submitBy.isDisabled());
  await photo("submissions", panel, "start");
  await confirmAction(page, button(panel, "删除"), /删除.*展厅地图/, false);
  assert.equal(projects.data.entries.length, 1);
}

export async function settings(ctx) {
  for (const test of [
    presets,
    catalog,
    schedule,
    gateTiming,
    ownerCorrection,
    teams,
    submissions,
  ]) {
    await test(ctx);
    console.info("主办板块", ctx.page.viewportSize().width, test.name);
  }
}
