import assert from "node:assert/strict";
import { button, click, pause, show } from "./scenes/browser.mjs";
import {
  choose,
  field,
  invitationReady,
  preview,
  schedule as chooseTime,
  step,
} from "../creation-flow.mjs";
import { checkTab, openEditor, openTab } from "../organizer-navigation.mjs";
import { manageUrl } from "./scenes/stage.mjs";
import { additions } from "./host-movie-data.mjs";
import { sessionName, taskName, verifySetup } from "./host-movie-activities.mjs";

async function adopt(page, form, draft, shot) {
  const idea = field(form, "说一句话让 AI 填");
  await show(page, idea, 1050);
  await idea.fill(draft.idea);
  await idea.press("Home");
  await pause(page, 1200);
  await click(button(form, "AI 帮我填"));
  const { fill } = draft.result;
  if (fill && Object.values(fill).some(Boolean)) {
    await show(page, form.locator(".ce-tip"), 2000);
  } else {
    // 旧的核准答复没有 fill，页面应提示手填。这里也不能自行补造模型答复。
    const problem = form.getByRole("alert").filter({ hasText: "没有读到能确定的内容" });
    await show(page, problem, 2000);
    await click(button(form, "下一步"));
  }
  await step(page, 2);
  const title = field(form, "活动叫什么");
  const description = form.getByLabel(/介绍一下/);
  assert.equal(await title.inputValue(), fill?.title ?? "");
  assert.equal(await description.inputValue(), fill?.description ?? "");
  assert.equal(await field(form, "在哪里").inputValue(), fill?.location ?? "");
  if (!fill?.title) await title.fill(draft.result.title);
  if (!fill?.description) await description.fill(draft.result.description);
  await show(page, description, 1600);
  await shot("proposal");
}

export async function previewEvent(page, state, shot) {
  const form = await step(page, 1);
  await pause(page, 1600);
  await shot("start");
  await choose(form, "比赛", "我来审核");
  await show(page, form.locator(".ce-types"), 1750);
  await shot("template");
  await adopt(page, form, state.draft, shot);
  await chooseTime(form, "2031-09-16", "09:00", "18:00");
  const venue = field(form, "在哪里");
  await venue.fill(state.event.home.poster.location);
  await show(page, venue, 1450);
  await shot("time-place");
  await field(form, "自己填人数").fill("120");
  await click(button(form, "组队"));
  await show(page, field(form, "自己填人数"), 1500);
  const { fill, title } = state.draft.result;
  await preview(page, fill?.title ?? title, "申请参加");
  await show(page, form.locator(".ce-cover"), 1900);
  await shot("draft-poster");
  assert(!state.owned && !state.creation);
}

export async function publishEvent(page, state, shot) {
  const submit = button(page, "发布");
  await show(page, submit, 1650);
  await shot("ready");
  await click(submit);
  await page.getByRole("heading", { name: "发布好了" }).waitFor();
  assert.equal(state.owned.status, "published");
  const manage = await invitationReady(page, "/organizer/new", state.owned, "申请参加");
  await show(page, page.locator(".ce-message"), 1850);
  await shot("published");
  await click(manage);
  await page.waitForURL(manageUrl);
  await checkTab(page, "首页");
  const issues = page.locator('.console-task[href^="#event-activity-"]');
  await show(page, issues.first(), 1900);
  assert.equal(await issues.count(), 2);
  assert.equal(await button(page, "发布活动").count(), 0);
  await shot("before-setup");
}

export async function invitation(page, state) {
  await openTab(page, "设置");
  for (const [name, value] of additions(state.draft.result)) {
    const dialog = await openEditor(page, name);
    await dialog.getByRole("textbox").fill(Array.isArray(value) ? value.join(" ") : value);
    await click(button(dialog, "保存"));
    await dialog.waitFor({ state: "detached" });
    assert(state.edited.has(name));
  }
  await click(page.locator('.console-body a[href="#event-invite"]'));
  const modal = page.getByRole("dialog", { name: "发邀请" });
  assert.equal(await modal.locator(".ap-share-code span").innerText(), state.owned.code);
  await click(button(modal, "海报与二维码"));
}

async function schedule(page, activities, shot) {
  await click(page.locator(".console-task").filter({ hasText: "日程环节" }));
  const panel = activities.locator('.ec-panel[aria-label="日程设置"]');
  const add = button(panel, "添加环节");
  await show(page, add, 1250);
  await click(add);
  await field(panel, "环节名称").fill(sessionName);
  await field(panel, "会场（选填）").fill("主会场");
  assert.equal(await field(panel, "开始时间").inputValue(), "2031-09-16T09:00");
  await field(panel, "结束时间（选填）").fill("2031-09-16T12:00");
  await show(page, field(panel, "开始时间"), 1500);
  await shot("schedule");
  await click(button(panel, "保存环节"));
  await show(page, panel.getByText(sessionName, { exact: true }), 1250);
  await click(button(panel, "返回板块列表"));
}

async function postponeContest(page, activities, shot) {
  const contest = activities.locator(".ec-module").filter({ hasText: "比赛" });
  await show(page, contest, 1050);
  await click(contest);
  const panel = activities.locator('.ec-panel[aria-label="比赛设置"]');
  const judges = panel.getByText(/请从本场成员中指定评委/);
  await show(page, judges, 1700);
  await shot("no-judges");
  await click(button(panel, "关闭板块"));
  await button(panel, "重新开放").waitFor();
  await click(button(panel, "返回板块列表"));
  await show(page, contest, 1200);
  assert.match(await contest.innerText(), /已关闭/);
}

async function openTasks(page, activities, shot) {
  const add = activities.locator(".ec-new");
  await click(add.locator("summary"));
  await add.locator("select").selectOption("tasks");
  await show(page, add, 1450);
  await click(button(add, "添加打卡任务"));
  const panel = activities.locator('.ec-panel[aria-label="打卡任务设置"]');
  const newTask = button(panel, "添加任务");
  await show(page, newTask, 1050);
  await click(newTask);
  await field(panel, "任务 1 名称").fill(taskName);
  await field(panel, "说明（选填）").fill("试着读出一次距离，记录你观察到的变化。");
  const save = button(panel, "保存任务");
  await show(page, panel.getByRole("combobox", { name: /完成方式/ }), 1650);
  await shot("task");
  await click(save);
  await panel.getByText("打卡任务 · 1 项", { exact: true }).waitFor();
  await click(button(panel, "重新开放"));
  await button(panel, "关闭板块").waitFor();
  await pause(page, 1250);
}

export async function prepareVenue(page, state, shot) {
  const activities = page.locator("#event-activities");
  await schedule(page, activities, shot);
  await postponeContest(page, activities, shot);
  await openTasks(page, activities, shot);
  verifySetup(state.boards, state.owned);
  await openTab(page, "首页");
  await page.locator("#event-setup").waitFor();
  assert.equal(await page.locator('.console-task[href^="#event-activity-"]').count(), 0);
}
