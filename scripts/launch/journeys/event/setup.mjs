import assert from "node:assert/strict";
import {
  admitted,
  button,
  click,
  dashboard,
  editBoard,
  eventPath,
  exact,
  field,
  listBoards,
  newAddress,
  phase,
  prize,
  sessionTitle,
  shot,
  taskTitle,
} from "./ui.mjs";

async function prepare(c, kind, title) {
  if ((await listBoards(c))[kind]) return editBoard(c, kind);
  const page = await dashboard(c, "activities");
  const add = page.locator(".ec-new");
  await add.locator("summary").click();
  await add.getByLabel("类型").selectOption(kind);
  await field(add, "板块名称").fill(title);
  await click(add, "添加" + title);
  const panel = page.locator(".ec-panel");
  await panel.getByRole("heading", { name: title, exact: true }).waitFor();
  return panel;
}

async function enable(panel) {
  const show = button(panel, "重新开放");
  if (await show.isVisible()) await show.click();
  await button(panel, "关闭板块").waitFor();
}

export async function prepareTasks(c) {
  const panel = await prepare(c, "tasks", "打卡任务");
  await button(panel, "添加任务").waitFor();
  if (!(await field(panel, "任务 1 名称").count())) {
    await click(panel, "添加任务");
    await field(panel, "任务 1 名称").fill(taskTitle);
    await field(panel, "说明（选填）").fill("给现场伙伴演示一次从楼梯绕到坡道的指路提示。");
    await click(panel, "保存任务");
    await button(panel, "保存任务").waitFor({ state: "hidden" });
  }
  await enable(panel);
  await shot(
    c,
    "host",
    "01-task",
    "开放一项打卡任务，由演示者本人确认",
    field(panel, "任务 1 名称"),
  );
}

export async function prepareLottery(c) {
  const panel = await prepare(c, "lottery", "抽奖");
  const { tasks, checkin } = await listBoards(c);
  await button(panel, "添加奖项").waitFor();
  if (!(await field(panel, "奖项 1 名称").count())) {
    await panel.getByLabel("签到要求").selectOption(checkin.id);
    await panel.getByLabel("打卡要求").selectOption(tasks.id);
    await panel.getByLabel(/至少完成几项/).fill("1");
    await click(panel, "添加奖项");
    await field(panel, "奖项 1 名称").fill(prize);
    await click(panel, "保存抽奖设置");
    await button(panel, "保存抽奖设置").waitFor({ state: "hidden" });
  }
  await enable(panel);
  const { lottery } = await listBoards(c);
  assert.equal(lottery.links.attendees, checkin.id);
  assert.equal(lottery.links.completions, tasks.id);
  assert.equal(lottery.config.prizes[0].name, prize);
  assert.equal(lottery.config.min_tasks, 1);
  await shot(
    c,
    "host",
    "01-prize",
    "签到并完成一次打卡，就能参加手绘地图抽奖",
    panel.getByLabel("打卡要求"),
  );
}

export async function verifyPreset(c) {
  const boards = await listBoards(c);
  for (const [kind, title] of Object.entries({
    schedule: "日程",
    checkin: "签到",
    team: "组队",
    board: "项目看板",
    contest: "比赛",
    tasks: "打卡任务",
    lottery: "抽奖",
  })) {
    assert.equal(boards[kind].title, title);
    assert(boards[kind].open, title + "还未开启");
  }
  assert.equal(boards.board.links.teams, boards.team.id);
  assert.equal(boards.contest.links.entries, boards.board.id);
  c.state.hack.boards = Object.fromEntries(
    Object.entries(boards).map(([kind, item]) => [kind, item.id]),
  );
  const page = await dashboard(c, "activities");
  const list = page.locator(".ec-picker");
  await exact(list, "比赛").waitFor();
  await shot(
    c,
    "host",
    "01-boards",
    "现场板块已开启，日程要加环节，比赛要指定评委",
    exact(list, "项目看板"),
  );
}

export async function moveVenue(c) {
  const page = await dashboard(c, "edit");
  const venue = (await c.read("host", eventPath(c))).info.location;
  const link = page.locator('.console-body a[href="#event-change-location"]');
  if (venue !== newAddress) {
    await link.click();
    const dialog = page.getByRole("dialog", { name: "修改地点" });
    await field(dialog, "地点").fill(newAddress);
    const send = button(dialog, "保存并通知 " + admitted.length + " 人");
    await shot(c, "host", "01-change", "主办方改到二楼，保存前确认站内通知将发给五人", send);
    await send.click();
    await dialog.waitFor({ state: "hidden" });
  }
  await shot(
    c,
    "host",
    "01-changed",
    "后台的活动地点已改为二楼靠江展厅",
    link.filter({ hasText: newAddress }),
  );
}

function clock(time, minutes) {
  return new Date(time + 8 * 3600_000 + minutes * 60_000).toISOString().slice(0, 16);
}

async function session(panel, start, minutes, title, detail) {
  const row = panel.locator(".ec-sessions li").filter({ hasText: title });
  if (await row.count()) return;
  await click(panel, "添加环节");
  const form = panel.locator("form").filter({ has: field(panel.page(), "环节名称") });
  await field(form, "环节名称").fill(title);
  await field(form, "开始时间").fill(clock(start, minutes));
  await field(form, "结束时间（选填）").fill(clock(start, minutes + 45));
  await field(form, "地点（选填）").fill(newAddress);
  await field(form, "环节说明（选填）").fill(detail);
  await click(form, "保存环节");
  await row.waitFor();
}

export async function schedule(c) {
  const panel = await editBoard(c, "schedule");
  await button(panel, "添加环节").waitFor();
  const base = (c.state.hack.start ??= Date.now());
  await c.save();
  await session(panel, base, 0, sessionTitle, "每组找一处容易走错的路口，记下绕行的办法。");
  await session(panel, base, 50, "原型共创", "把试走记录变成一张能点的地图，结对测试。");
  await session(panel, base, 100, "作品演示与投票", "每队三分钟演示，再听评委提问。");
  await shot(
    c,
    "host",
    "01-schedule",
    "主办方排好试走、共创、演示三个环节",
    exact(panel, sessionTitle),
  );
}

export async function selectJudge(c) {
  const name = c.names.judge;
  const page = await dashboard(c, "admins");
  const row = page.locator("#event-admins tr").filter({ hasText: name });
  const duty = button(row, "评委");
  if ((await duty.getAttribute("aria-pressed")) !== "true") await duty.click();
  await row.locator("button[aria-pressed=true]").filter({ hasText: "评委" }).waitFor();
  await shot(c, "host", "01-judge-duty", "在活动名单中给" + name + "设置评委身份", row);
  const panel = await editBoard(c, "contest");
  await click(panel, "选评委");
  const candidate = panel.getByRole("checkbox", { name: name + "（活动评委）" });
  if (!(await candidate.isChecked())) await candidate.click();
  await exact(panel, "本场评委 · 1 人").waitFor();
  assert(await candidate.isChecked(), "比赛评委与已指定的活动评委不一致");
  await shot(c, "host", "01-judge", "在比赛中再次指定" + name + "，本场共有一名评委", candidate);
}

export async function openProjection(c) {
  await phase(c, "checkin", "签到");
  const panel = await editBoard(c, "checkin");
  const screen = panel.getByRole("link", { name: "打开签到大屏" });
  await screen.click();
  const page = panel.page();
  const expected = c.state.hack.manage + "/checkin/" + c.state.hack.boards.checkin;
  await page.waitForURL((url) => url.pathname === expected);
  const qr = page.getByRole("img", { name: "签到二维码" });
  await shot(c, "host", "01-projection", "签到大屏已打开，到场计数为零", qr);
  assert.equal(await page.locator(".act-count b").innerText(), "0");
  // 只保留大屏地址。参加者扫码当下再读动态码，换码后不能复用旧凭据。
  c.state.hack.checkin = expected;
}
