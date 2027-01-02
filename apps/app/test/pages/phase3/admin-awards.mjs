import assert from "node:assert/strict";
import { accounts } from "./scenes/stage.mjs";
import { button } from "./scenes/browser.mjs";
import { sampleCode, scoreSample } from "./admin-actions.mjs";
import { choose, personRow, save, selected, setTimes } from "./admin-interactions.mjs";

async function judging(ctx) {
  const { state, panel, photo } = ctx;
  const { contest, projects } = state.boards;
  await choose(ctx, contest);
  assert.equal(await panel.getByLabel("参赛的是").inputValue(), "entries");
  assert.equal(await panel.getByLabel("作品来源").inputValue(), projects.id);
  assert.equal(await panel.getByLabel("怎么算成绩").inputValue(), "combined");
  await setTimes(ctx, contest, "13:10", "16:00");
  await panel.getByLabel("赛道（用顿号分开）").fill("无障碍、开源硬件");
  await panel.getByLabel("每人观众票").fill("2");
  await panel.getByLabel("评分项 1", { exact: true }).fill("易用性");
  assert(await button(panel, "公布名次").isDisabled());
  await save(ctx, button(panel, "保存评分规则"));
  assert.equal(contest.config.criteria[0].name, "易用性");
  assert.equal(contest.config.audience_votes, 2);
  assert.deepEqual(contest.config.tracks, ["无障碍", "开源硬件"]);
  await button(panel, "选评委").click();
  const rival = personRow(panel, accounts.rival.display_name).getByRole("checkbox");
  assert(await personRow(panel, accounts.judge.display_name).getByRole("checkbox").isChecked());
  await save(ctx, rival);
  assert(await rival.isChecked());
  assert.deepEqual(contest.config.judges, [accounts.judge.id, accounts.rival.id]);
  await photo("judges", panel.getByRole("heading", { name: /本场评委/ }));
  await button(panel, "收起名单").click();
  const track = panel.getByLabel(contest.data.entries[0].title + "的赛道");
  await save(ctx, () => track.selectOption("无障碍"));
  assert.equal(await track.inputValue(), "无障碍");
}

async function publication(ctx) {
  const { state, panel, photo, page } = ctx;
  const { contest } = state.boards;
  scoreSample(state);
  await page.reload();
  await selected(ctx, contest);
  assert(await panel.getByLabel("评分项 1", { exact: true }).isDisabled());
  assert(await panel.getByLabel("参赛的是").isDisabled());
  assert(await panel.getByLabel("怎么算成绩").isDisabled());
  await panel.getByText("实时汇总 · 仅管理者可见").waitFor();
  await save(ctx, button(panel, "公布名次"), /打分和投票会停止.*确认公布/);
  assert.equal(contest.data.published_at, state.event.home.as_of);
  await panel.getByText("第 1 名").waitFor();
  await panel.getByText(/18 分.*1 位评委.*2 票/).waitFor();
  assert.equal(await button(panel, "选评委").count(), 0);
  await photo("published", panel, "start");
  await save(ctx, button(panel, "撤回公布"), /撤回公布.*暂时看不到名次/);
  assert.equal(contest.data.published_at, null);
  await panel.getByText("实时汇总 · 仅管理者可见").waitFor();
}

async function tasks(ctx) {
  const { state, panel, photo } = ctx;
  const { tasks } = state.boards;
  await choose(ctx, tasks);
  await setTimes(ctx, tasks, "13:30", "17:30");
  assert.equal(await button(panel, "查看现场口令").count(), 0);
  await setTimes(ctx, tasks, "13:05", "17:30");
  const visible = panel.getByText(sampleCode, { exact: true });
  assert.equal(await visible.count(), 0);
  await button(panel, "查看现场口令").click();
  await visible.waitFor();
  await button(panel, "收起口令").click();
  await visible.waitFor({ state: "detached" });
  await button(panel, "添加任务").click();
  await panel.getByLabel("任务 4 名称").fill("完成触感地图试玩");
  await panel.getByLabel("完成方式").last().selectOption("organizer");
  await panel.getByLabel("说明（选填）").last().fill("请到体验厅找工作人员确认");
  await save(ctx, button(panel, "保存任务"));
  assert.equal(tasks.config.tasks.length, 4);
  assert.equal(tasks.config.tasks.at(-1).verify, "organizer");
  assert.equal(tasks.config.opens_at, "2031-09-16T05:05:00.000Z");
  await photo("task-settings", panel.getByLabel("任务 4 名称"));
}

async function eligibility(ctx) {
  const { state, panel, photo } = ctx;
  const { lottery, tasks, checkin } = state.boards;
  await choose(ctx, lottery);
  await setTimes(ctx, lottery, "15:00");
  assert.equal(await button(panel, "开奖").count(), 0);
  await panel.getByLabel("签到要求").selectOption(checkin.id);
  await panel.getByLabel("打卡要求").selectOption(tasks.id);
  await panel.getByLabel("至少完成几项").fill("1");
  await panel.getByLabel("奖项 1 名称").fill("手绘地图集");
  await save(ctx, button(panel, "保存抽奖设置"));
  assert.equal(lottery.config.prizes[0].name, "手绘地图集");
  assert.equal(lottery.config.min_tasks, 1);
  await setTimes(ctx, lottery, "13:15");
  await panel.getByText("还能抽 3 人").waitFor();
  await photo("lottery", panel, "start");
}

async function draw(ctx) {
  const { panel, photo, state } = ctx;
  const { lottery } = state.boards;
  await save(ctx, button(panel, "开奖"), /手绘地图集.*抽出 2 人/);
  await panel.getByRole("heading", { name: "幸运开奖" }).waitFor();
  const winners = panel.locator('.jr-prizes[data-controls="true"] > li > ul > li');
  assert.deepEqual(await winners.locator("span").allTextContents(), ["顾言", "知遥"]);
  assert(await panel.getByLabel("签到要求").isDisabled());
  assert(await panel.getByLabel("打卡要求").isDisabled());
  const first = winners.filter({ hasText: "顾言" });
  await save(ctx, button(first, "作废“顾言”的“手绘地图集”中奖记录"), /作废.*顾言.*不再参加/);
  assert.equal(lottery.data.winners.length, 1);
  await save(ctx, button(panel, "补抽"), /手绘地图集.*抽出 1 人/);
  assert.deepEqual(await winners.locator("span").allTextContents(), ["知遥", "向晴"]);
  assert.equal(await button(panel, "补抽").count(), 0);
  assert.equal(await button(panel, "开奖").count(), 0);
  await photo("redraw", panel.getByText("中奖名单", { exact: true }));
}

export async function awards(ctx) {
  for (const test of [judging, publication, tasks, eligibility, draw]) {
    await test(ctx);
    console.info("主办板块", ctx.page.viewportSize().width, test.name);
  }
}
