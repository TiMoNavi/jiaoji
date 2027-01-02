import assert from "node:assert/strict";
import {
  button,
  click,
  dashboard,
  eventPath,
  exact,
  field,
  home,
  openedBoard,
  part,
  phase,
  shot,
  title,
  until,
} from "./ui.mjs";

const boards = { team: "组队", board: "项目看板", contest: "比赛" };
const steps = {
  competing: {
    label: "比赛进行",
    headline: "组好队，把试走记录做成作品",
    goal: "找到能一起做地图、拍路线的伙伴",
    action: ["team", "去组队"],
    tasks: [
      ["team", "建队或加入队伍"],
      ["board", "到项目看板交作品"],
    ],
    layout: "workshop",
  },
  judging: {
    label: "评选",
    headline: "看作品演示，给喜欢的作品投票",
    goal: "和参赛者交流试走和制作原型的经验",
    action: ["contest", "去看比赛"],
    tasks: [
      ["board", "浏览作品"],
      ["contest", "参加评选"],
    ],
    layout: "showcase",
  },
  awards: {
    label: "颁奖",
    headline: "等主办方公布名次，回看获奖作品",
    goal: "认识想继续合作的参赛者",
    action: ["contest", "查看比赛"],
    tasks: [
      ["contest", "公布后查看名次"],
      ["board", "回看参赛作品"],
    ],
    layout: "showcase",
  },
  after: {
    label: "回顾",
    headline: "回看江畔的作品和比赛结果",
    goal: "和这次试走认识的伙伴保持联系",
    action: ["board", "回看作品"],
    tasks: [
      ["board", "查看项目看板"],
      ["contest", "回看比赛结果"],
    ],
    layout: "review",
  },
};

const select = (scope, name) => scope.getByRole("combobox", { name, exact: true });

async function setAction(c, form, name, [kind, label]) {
  const destination = select(form, name + "去哪里");
  const id = c.state.hack.boards[kind];
  assert(id, "请先核对本场的" + boards[kind]);
  await destination.selectOption({ value: id, label: boards[kind] });
  await field(form, name + "文字").fill(label);
}

async function addStep(c, editor, key) {
  const step = steps[key];
  await editor.locator(".timeline-add").click();
  const form = editor.locator(".timeline-list > li:last-child .timeline-fields");
  await field(form, "名称").fill(step.label);
  await field(form, "参加者看到的一句话").fill(step.headline);
  await field(form, "找人目标").fill(step.goal);
  await setAction(c, form, "主按钮", step.action);
  await form.locator(".timeline-extras summary").click();
  // 选为活动后，页面会锁定布局选择器。先把实际保存的布局也选成活动回顾。
  await select(form, "推荐页布局").selectOption(step.layout);
  if (key === "after") await select(form, "属于").selectOption("after");
  for (const [index, task] of step.tasks.entries()) {
    await click(form.locator(".timeline-highlights"), boards[task[0]]);
    await click(form, "添加小步");
    await setAction(c, form, "小步 " + (index + 1), task);
  }
  await shot(
    c,
    "host",
    "01-add-" + key,
    "主办方设置“" + step.label + "”的主线和入口，尚未保存",
    select(form, "主按钮去哪里"),
  );
}

function verifyAction(c, actual, [kind, label]) {
  assert.equal(actual.target, kind);
  assert.equal(actual.activity_id, c.state.hack.boards[kind]);
  if (label) assert.equal(actual.label, label);
}

function checkSteps(c, plan) {
  assert.equal(plan.event_id, c.state.hack.id);
  assert.equal(plan.template_id, "hackathon");
  assert(!plan.ended && !plan.legacy, "请核对本场是否仍可编辑");
  const keys = Object.keys(steps);
  const labels = ["签到", ...keys.map((key) => steps[key].label)];
  assert.deepEqual(
    plan.phases.map((step) => step.label),
    labels.slice(0, plan.phases.length),
  );
  const ids = { checkin: plan.phases[0].id };
  for (const [index, actual] of plan.phases.slice(1).entries()) {
    const key = keys[index];
    const step = steps[key];
    assert.equal(actual.period, key === "after" ? "after" : "live");
    assert.equal(actual.layout, step.layout);
    assert.equal(actual.guide.headline, step.headline);
    verifyAction(c, actual.guide.button, step.action);
    assert.equal(actual.guide.steps.length, step.tasks.length);
    for (const [i, task] of step.tasks.entries()) verifyAction(c, actual.guide.steps[i], task);
    assert.deepEqual(
      actual.guide.focus_ids,
      step.tasks.map(([kind]) => c.state.hack.boards[kind]),
    );
    ids[key] = actual.id;
  }
  return ids;
}

export async function prepareTimeline(c) {
  const page = await dashboard(c, "timeline");
  const event = await c.read("host", eventPath(c));
  assert.equal(event.info.title, title);
  assert.equal(event.status, "published");
  assert(event.info.untimed && event.is_owner, "请用本场主办方手动推进");
  const path = eventPath(c) + "/phases";
  const initial = await c.read("host", path);
  const ids = checkSteps(c, initial);
  assert.equal(initial.current_phase, ids.checkin, "编辑安排时应仍在签到");
  await page.getByRole("link", { name: "编辑活动步骤" }).click();
  const editor = page.locator("#event-timeline .timeline-edit");
  await button(editor, "编辑时间线").waitFor();
  const missing = Object.keys(steps).filter((key) => !ids[key]);
  if (missing.length) {
    for (const key of missing) await addStep(c, editor, key);
    await click(editor, "保存时间线");
    await exact(page.locator("#event-timeline"), "时间线已保存。").waitFor();
    await button(editor, "编辑时间线").waitFor();
  }
  const saved = await c.read("host", path);
  assert.deepEqual(saved.phases.slice(0, initial.phases.length), initial.phases, "原步骤发生变化");
  assert.equal(saved.current_phase, ids.checkin);
  assert.equal(saved.phases.length, 1 + Object.keys(steps).length);
  c.state.hack.phaseIds = checkSteps(c, saved);
  await c.save();
  const list = editor.locator(".timeline-list");
  assert.deepEqual(
    await list.locator(".timeline-title strong").allTextContents(),
    saved.phases.map((step) => step.label),
  );
  await shot(c, "host", "01-timeline", "现场从签到到颁奖，活动结束后进入回顾，当前仍在签到", list);
}

async function latestNotice(c, role, revision) {
  const path = eventPath(c) + "/notifications";
  // 各次切换标题相同。旧通知失效后仍留在列表，按本场当前版本复核。
  return until(
    async () => {
      const { items } = await c.read(role, path);
      const item = items.find((row) => row.kind === "phase");
      if (!item) return;
      const { target } = await c.read(role, path + "/" + item.id + "/open");
      if (target?.version !== revision) return;
      assert.equal(target.kind, "phase");
      assert.equal(target.event_id, c.state.hack.id);
      assert.equal(target.target_id, c.state.hack.id);
      assert.equal(item.title, "活动已切换时段");
      return item;
    },
    Boolean,
    "没有收到本次步骤切换通知",
  );
}

async function showNotice(c, role, page, key, revision) {
  const item = await latestNotice(c, role, revision);
  await page.locator(".mh-bell").click();
  const time = page.locator('time[datetime="' + item.occurred_at + '"]');
  const notice = page
    .locator(".mh-news-center .mh-news-item")
    .filter({ has: time, hasText: item.title });
  await shot(
    c,
    role,
    "01-notice-" + key,
    "进入“" + steps[key].label + "”后，" + c.names[role] + "收到“活动已切换时段”",
    notice,
  );
  await notice.click();
  await page.waitForURL((url) => url.pathname === c.state.hack.home && url.hash === "#intro");
}

export async function verifyPhase(c, key) {
  const role = key === "judging" ? "judge" : "maker";
  const step = steps[key];
  const page = await home(c, role);
  const data = await c.read(role, eventPath(c) + "/home");
  assert.equal(data.event_id, c.state.hack.id);
  assert.equal(data.status, "published");
  assert.equal(data.ended, key === "after");
  assert.equal(data.current_phase, c.state.hack.phaseIds[key]);
  assert.equal(data.main.headline, step.headline);
  verifyAction(c, data.main.button, [step.action[0]]);
  assert.equal(data.main.steps.length, step.tasks.length);
  for (const [i, task] of step.tasks.entries()) verifyAction(c, data.main.steps[i], task);
  const guide = page.locator(".mh-guide");
  await guide.locator('[aria-current="step"]').filter({ hasText: step.label }).waitFor();
  await exact(guide.locator(".mh-quest"), step.headline).waitFor();
  await button(guide, data.main.button.label).and(guide.locator(".mh-action")).waitFor();
  if (data.ended) {
    assert.equal(data.schedule.mode, "recap");
    await exact(guide.locator(".mh-quest-top"), "活动已结束").waitFor();
    await exact(page.locator(".mh-agenda"), "活动回顾").waitFor();
  }
  const id = data.ended ? "02-ended" : "06-phase-" + key;
  const caption = data.ended
    ? "林禾看到活动已结束，可以回看作品和比赛结果"
    : c.names[role] + "看到活动已进入“" + step.label + "”";
  await shot(c, role, id, caption, guide);
  await showNotice(c, role, page, key, data.phase_version);
}

export async function advance(c, key) {
  await part(c, "switch-" + key, () => phase(c, key, steps[key].label));
  await verifyPhase(c, key);
}

export async function followGuide(c, role, key, kind) {
  const page = await home(c, role);
  const guide = page.locator(".mh-guide");
  const step = steps[key];
  await guide.locator('[aria-current="step"]').filter({ hasText: step.label }).waitFor();
  if (kind === step.action[0]) await guide.locator(".mh-action").click();
  else {
    const task = step.tasks.find(([target]) => target === kind);
    assert(task);
    await guide.locator(".mh-steps button").filter({ hasText: task[1] }).click();
  }
  return openedBoard(c, page, kind);
}
