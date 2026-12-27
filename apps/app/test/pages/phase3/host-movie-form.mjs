import assert from "node:assert/strict";
import { button, click, link, pause, show } from "./scenes/browser.mjs";
import { manageUrl, site } from "./scenes/stage.mjs";
import { sessionName, taskName } from "./host-movie-activities.mjs";

const field = (scope, name) => scope.getByLabel(name, { exact: true });

async function chooseTemplate(page, shot) {
  await pause(page, 1600);
  await shot("start");
  await click(button(page, "直接填表"));
  await page.waitForURL(site + "/organizer/new/form");
  const form = page.locator(".host-editor");
  const hackathon = form.getByRole("radio", { name: "黑客松", exact: true });
  await hackathon.waitFor();
  await pause(page, 1050);
  await click(hackathon);
  assert(await hackathon.isChecked());
  assert.equal(await field(form, "报名方式").inputValue(), "approval");
  await show(page, form.locator(".host-templates"), 1750);
  await shot("template");
  return form;
}

async function adopt(page, form, draft, shot) {
  const idea = field(form, "说一句话，让 AI 起草");
  await show(page, idea, 1050);
  await idea.fill(draft.idea);
  await idea.press("Home");
  await pause(page, 1200);
  await click(button(form, "起草"));
  const card = form.locator(".host-proposal");
  await show(page, card, 2600);
  assert.equal(await card.locator("strong").innerText(), draft.result.title);
  await shot("proposal");
  await click(button(card, "采用文案"));
  const title = form.getByPlaceholder("例如：智能硬件黑客松");
  const description = form.getByPlaceholder("这场活动做什么", { exact: false });
  assert.equal(await title.inputValue(), draft.result.title);
  assert.equal(await description.inputValue(), draft.result.description);
  await show(page, description, 1600);
}

async function enterFacts(page, form, state, shot) {
  const times = form.locator('input[type="datetime-local"]');
  await times.first().fill("2031-09-16T09:00");
  await times.last().fill("2031-09-16T18:00");
  const venue = form.getByPlaceholder("例如：杭州 未来科技城");
  await venue.fill(state.event.home.poster.location);
  await show(page, venue, 1450);
  await shot("time-place");
  await field(form, "名额").fill("120");
  await field(form, "费用").fill("免费");
  await show(page, field(form, "名额"), 1500);
  if (await link(form, "看海报").isVisible()) await click(link(form, "看海报"));
  await show(page, form.locator(".host-preview"), 1900);
  await shot("draft-poster");
}

export async function createDraft(page, state, shot) {
  const form = await chooseTemplate(page, shot);
  await adopt(page, form, state.draft, shot);
  await enterFacts(page, form, state, shot);
  assert.equal(await button(form, "发布活动").count(), 0);
  await click(button(form, "保存草稿"));
  await page.waitForURL(manageUrl);
  await page.locator("#event-activities .ec-picker").waitFor();
  const issues = page.locator(".org-problems");
  await show(page, issues, 1900);
  assert.equal(await issues.locator("li").count(), 2);
  assert.equal(await button(page, "发布活动").count(), 0);
  await shot("before-setup");
}

async function schedule(page, activities, shot) {
  await click(page.locator(".org-problems a").filter({ hasText: "日程环节" }));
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
  await pause(page, 1250);
}

export async function prepareVenue(page, shot) {
  const activities = page.locator("#event-activities");
  await schedule(page, activities, shot);
  await postponeContest(page, activities, shot);
  await openTasks(page, activities, shot);
  await click(link(page.locator(".ap-settings-nav"), "总览"));
  await button(page, "发布活动").waitFor();
  assert.equal(await page.locator(".org-problems").count(), 0);
}
