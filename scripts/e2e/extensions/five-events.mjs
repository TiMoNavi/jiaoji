import { randomUUID } from "node:crypto";
import { act, create, edit, section, verify, view } from "../onsite-client.mjs";
import { changeMember, join, member, send } from "../registration-client.mjs";

const empty = { template_id: "custom", policy: "open", size: 0 };
const conference = { template_id: "academic", policy: "approval", size: 2 };
const hidden = ["plaza", "album", "feedback", "icebreaker"];

async function actors({ register, step }) {
  const person = (name) => register("five-" + randomUUID().slice(0, 12), name);
  const host = await person("星桥主办");
  const first = await person("星桥小杉");
  const second = await person("星桥小栗");
  const outside = await person("星桥访客");
  const ids = [host, first, second, outside].map((actor) => actor.id);
  verify(new Set(ids).size === 4, "五场活动的账号重复");
  return { host, admin: host, first, second, outside, step };
}

async function draft(people, title, { template_id, policy, size }) {
  const event = await send(people.host, "/api/events", "POST", 201, {
    template_id,
    request_id: randomUUID(),
    title,
    description: "星桥社团联调专用的虚构活动",
    location: "星桥活动中心",
    organizer_name: "星桥社团",
    untimed: true,
    settings: { entrances: { hidden } },
  });
  verify(event.id && event.status === "draft" && !event.code, "建场没有得到未发布的草稿");
  const path = "/api/events/" + event.id;
  const setup = await send(people.host, path + "/setup");
  verify(setup.state === "ready" && setup.template_id === template_id, "模板初始化不符");
  verify(event.join_policy === policy && setup.activities.length === size, "谁能来或初始板块不符");
  return { ...people, path, title, id: event.id, template_id, policy };
}

async function home({ first, path, title, id, template_id }) {
  const page = await send(first, path + "/home");
  verify(page.event_id === id && page.poster.title === title, "成员首页活动不符");
  verify(page.template_id === template_id && !page.issues.length, "首页模板不符或数据不完整");
  return page;
}

function verifyEntrances(page, boards) {
  verify(!page.ended && page.slots.length === boards.length, "成员首页入口数量不符");
  for (const board of boards) {
    const slot = page.slots.find((item) => item.instance_id === board.id);
    verify(slot?.kind === board.kind && slot.status !== "closed", "成员首页缺少" + board.kind);
  }
  verify(!page.secondary?.length, "成员首页仍有未开放的小组件");
}

async function admit(room, boards) {
  const { host, first, second, outside, path } = room;
  const { activities, issues } = await send(host, path + "/setup");
  verify(!issues.length && activities.length === boards.length, "发布前板块数量或设置不符");
  for (const board of boards) {
    const saved = activities.find((item) => item.id === board.id);
    verify(saved?.kind === board.kind && saved.open, "板块尚未就绪");
  }
  const published = await send(host, path + "/publish", "POST");
  verify(published.status === "published" && published.code, "未发布或没有邀请码");
  verify(published.join_policy === room.policy && published.info.untimed, "谁能来或手动推进已改变");
  await send(outside, path + "/home", "GET", 404);
  for (const person of [first, second]) {
    if (room.policy === "approval") {
      await join(published, person, "pending");
      await member(room, person, "pending");
      await changeMember(room, person, "approve");
    } else await join(published, person, "active");
    await member(room, person, "active");
  }
  const page = await home(room);
  verifyEntrances(page, boards);
  return page;
}

async function finish(room) {
  const { first, outside, host, path } = room;
  await send(first, path + "/end", "POST", 404);
  const event = await send(host, path + "/end", "POST");
  const phases = await send(first, path + "/phases");
  const page = await home(room);
  verify(phases.ended && page.ended && event.info.ends_at, "结束后主办方与成员看到的状态不符");
  verify(page.poster.ends_at === event.info.ends_at, "结束时间没有同步到成员首页");
  await join(event, outside, 410);
}

async function lecture(room) {
  const { host, first, second, path } = room;
  const root = path + "/activities";
  const { items } = await send(host, root);
  const preset = (kind) => {
    const board = items.find((row) => row.kind === kind);
    verify(board, "学术模板缺少" + kind);
    return { ...board, root, path: root + "/" + board.id };
  };
  const schedule = preset("schedule");
  const checkin = preset("checkin");
  verify(checkin.links.sessions === schedule.id, "签到未关联本场日程");
  const talk = {
    id: randomUUID(),
    title: "沿河观星",
    speaker: "星桥讲师",
    description: "辨认春季星座",
    track: "主会场",
    location: "星桥一厅",
    starts_at: new Date(Date.now() - 300_000).toISOString(),
    ends_at: new Date(Date.now() + 3_600_000).toISOString(),
  };
  await edit(host, schedule, { config: { items: [talk] } });
  await edit(host, checkin, { config: { item_id: talk.id } });
  const page = await admit(room, [schedule, checkin]);
  const current = page.schedule.current;
  verify(current?.target_id === talk.id && current.speaker === talk.speaker, "讲者或日程不符");
  await act(first, schedule, "favorite", { item_id: talk.id, on: true });
  verify((await view(first, schedule)).favorites.includes(talk.id), "听众收藏未保存");
  verify(!(await view(second, schedule)).favorites.length, "收藏串到另一位听众");
  await send(first, checkin.path + "/code", "GET", 403);
  const { token } = await send(host, checkin.path + "/code");
  const result = await act(first, checkin, "scan", { token });
  verify(result.checked_in_at && !("present" in result), "听众签到回执或名单权限不符");
  const { present } = await view(host, checkin);
  verify(present.length === 1 && present[0].user_id === first.id, "签到记录不符");
}

function contest(room, source, scoring, links = {}) {
  const config = {
    source,
    scoring,
    criteria: [{ id: randomUUID(), name: "总分", max: 10 }],
    judges: [],
    tracks: [],
    audience_votes: scoring === "audience" ? 1 : 0,
    closes_at: null,
  };
  return create(room, "contest", { config, links });
}

async function publishRanks({ host, first, second }, match, winner, runnerUp) {
  await act(first, match, "publish", {}, 403);
  const before = await view(first, match);
  verify(before.results === null && !("manual" in before), "成员提前读到了成绩");
  const posted = await act(host, match, "publish", {});
  const { results, published_at } = await view(second, match);
  verify(published_at && published_at === posted.published_at, "公布时间不一致");
  verify(results?.length === 2, "参赛数量不符");
  verify(results[0].entry_id === winner && results[0].rank === 1, "第一名不符");
  verify(results[1].entry_id === runnerUp && results[1].rank === 2, "第二名不符");
  return results;
}

async function audienceVote(room, match, winner, runnerUp) {
  const ballot = { entry_id: winner, on: true };
  await act(room.first, match, "vote", ballot, 403);
  await act(room.second, match, "vote", ballot);
  const results = await publishRanks(room, match, winner, runnerUp);
  verify(results[0].votes === 1 && results[1].votes === 0, "有效票数不符");
  await act(room.second, match, "vote", { ...ballot, on: false }, 409);
}

async function photography(room, extra = false) {
  const board = await create(room, "board", { title: "个人摄影作品" });
  const match = await contest(room, "entries", "audience", { entries: board.id });
  await admit(room, [board, match]);
  const submit = async (person, title) => {
    const work = await act(person, board, "submit", { title, summary: "河畔光影", url: "" });
    const entry = work.entries.find((row) => row.mine);
    verify(
      work.by_team === false && entry?.id && entry.team_id === null,
      "个人作品错误关联到了队伍",
    );
    return entry.id;
  };
  const first = await submit(room.first, "河畔晨雾");
  const second = await submit(room.second, "暮色归舟");
  await audienceVote(room, match, first, second);
  room.step("个人摄影比赛原组合 · 无组队，按两份个人作品投票并公布名次");
  if (extra) await switchCompetition(room, board, match, first, second);
}

async function switchCompetition(room, board, match, first, second) {
  await edit(room.host, match, { open: false });
  await edit(room.host, board, { open: false });
  const individual = await contest(room, "members", "audience");
  verifyEntrances(await home(room), [individual]);
  const { entries } = await view(room.first, individual);
  const mine = entries.find((row) => row.mine);
  const other = entries.find((row) => !row.mine);
  verify(entries.length === 2 && mine && other, "报名人参赛名单不符");
  const peer = await view(room.second, individual);
  verify(peer.entries.find((row) => row.mine)?.id === other.id, "第二位报名人未参赛");
  await audienceVote(room, individual, mine.id, other.id);
  await edit(room.host, individual, { open: false });
  await edit(room.host, board, { open: true });
  await edit(room.host, match, { open: true });
  verifyEntrances(await home(room), [board, match]);
  const { results } = await view(room.second, match);
  verify(results?.[0]?.entry_id === first && results[1]?.entry_id === second, "原作品名次丢失");
  verify(
    results.length === 2 &&
      results[0].rank === 1 &&
      results[1].rank === 2 &&
      results[0].votes === 1 &&
      results[1].votes === 0,
    "重新开放后原作品名次或票数不符",
  );
  room.step("摄影赛追加 · 关闭作品和原比赛，只开报名人参赛，重新投票、公布");
}

async function team(person, board, name) {
  const data = await act(person, board, "create", { name, recruiting: "欢迎搭档" });
  verify(data.my_team_id, "建队未取得队伍编号");
  return data.my_team_id;
}

async function basketball(room) {
  const teams = await create(room, "team");
  const match = await contest(room, "teams", "manual", { teams: teams.id });
  await admit(room, [teams, match]);
  const first = await team(room.first, teams, "星火队");
  const second = await team(room.second, teams, "河岸队");
  const win = { entry_id: first, scoreline: "63 比 59", rank: 1 };
  await act(room.first, match, "record", win, 403);
  await act(room.host, match, "publish", {}, 409);
  await act(room.host, match, "record", win);
  await act(room.host, match, "record", { entry_id: second, rank: 2 });
  const [top, next] = await publishRanks(room, match, first, second);
  verify(top.title === "星火队" && next.title === "河岸队", "参赛队名不符");
  verify(top.scoreline === win.scoreline, "手动录入的比分不符");
  await act(room.host, match, "record", win, 409);
}

async function partners(room, extra = false) {
  const { first, second } = room;
  const entrances = { profile: false, people: false };
  await send(room.host, room.path, "PATCH", 200, { settings: { entrances } });
  const board = await create(room, "team", { config: { max_size: 2, closes_at: null } });
  await admit(room, [board]);
  const team_id = await team(first, board, "沿岸散步");
  const applied = await act(second, board, "apply", { team_id, note: "想一起观鸟" });
  const application = applied.teams[0].my_application;
  verify(application?.id && application.status === "pending", "搭档申请未送达");
  const input = { team_id, user_id: second.id, application_id: application.id };
  await act(second, board, "accept", input, 403);
  await act(first, board, "accept", input);
  const confirmed = await view(second, board);
  verify(confirmed.my_team_id === team_id && confirmed.teams[0].remaining === 0, "两人未组队成功");
  room.step("找搭子休闲局原组合 · 只开组队，申请人不能批准自己，队长批准后满员");
  if (!extra) return;
  await playTogether(room, board);
  verifyEntrances(await home(room), [board]);
  verify((await view(second, board)).my_team_id === team_id, "关闭附加玩法后组队记录丢失");
  room.step("休闲局追加 · 核对破冰入口，只有完成打卡的成员能中奖");
}

async function playTogether(room, board) {
  const { host, first, second, path } = room;
  const ice = { id: randomUUID(), kind: "icebreaker", title: "认识搭档", open: true };
  const entrances = { hidden: ["plaza", "album", "feedback"], widgets: [ice] };
  await send(host, path, "PATCH", 200, { settings: { entrances } });
  const task = { id: randomUUID(), title: "结伴散步", description: "走到河边", verify: "self" };
  const tasks = await create(room, "tasks", { config: { tasks: [task], closes_at: null } });
  const prize = { id: randomUUID(), name: "观鸟笔记本", count: 1 };
  const lottery = await create(room, "lottery", {
    links: { completions: tasks.id },
    config: { min_tasks: 1, prizes: [prize] },
  });
  const page = await home(room);
  verifyEntrances(page, [board, ice, tasks, lottery]);
  verify(
    page.slots.some((s) => s.kind === ice.kind && s.label === ice.title),
    "破冰入口缺失",
  );
  const draw = { prize_id: prize.id };
  await act(host, lottery, "draw", draw, 409);
  await act(first, tasks, "complete", { task_id: task.id });
  verify((await view(first, lottery)).eligible, "完成打卡后不能抽奖");
  verify(!(await view(second, lottery)).eligible, "未打卡的人进入了奖池");
  await act(first, lottery, "draw", draw, 403);
  await act(host, lottery, "draw", draw);
  const { winners } = await view(second, lottery);
  verify(
    winners.length === 1 && winners[0].user_id === first.id && winners[0].prize_id === prize.id,
    "开奖人选或奖项不符",
  );
  for (const extra of [lottery, tasks]) await edit(host, extra, { open: false });
  const widgets = [{ ...ice, open: false }];
  await send(host, path, "PATCH", 200, { settings: { entrances: { widgets, hidden } } });
}

function phase(id, label, board) {
  const button = { target: board.kind, activity_id: board.id, label };
  return {
    id,
    label,
    goal: "认识一起观星的伙伴",
    period: "live",
    layout: "workshop",
    guide: { button, steps: [], headline: label, focus: [board.kind], via: "discover" },
  };
}

async function plan(room, article, relay) {
  const { host, path } = room;
  const route = path + "/phases";
  const { revision, time_zone, template_id, phases } = await send(host, route);
  verify(phases.length === 1, "不设时间的空白活动初始步骤不符");
  await send(host, route, "PUT", 200, {
    revision,
    time_zone,
    template_id,
    phases: [phase("route", "阅读路线", article), phase("meet", "登记集合点", relay)],
  });
  const entrances = { order: [relay.id, article.id], profile: false, people: false };
  await send(host, path, "PATCH", 200, { settings: { entrances } });
}

async function signUp({ first, second }, relay) {
  const { commit_scope, can_submit } = await view(first, relay);
  verify(can_submit && commit_scope, "接龙无法提交");
  const input = {
    version: relay.version,
    expected_user_id: first.id,
    commit_scope,
    values: { note: "南门集合" },
  };
  await act(second, relay, "submit", input, 403);
  await act(first, relay, "submit", input);
  const own = await view(first, relay);
  const other = await view(second, relay);
  verify(own.mine.length === 1 && own.mine[0].values.note === input.values.note, "接龙未保存");
  verify(!other.mine.length && other.count === 1 && !other.can_submit, "满员或本人记录不符");
  await act(
    second,
    relay,
    "submit",
    {
      ...input,
      expected_user_id: second.id,
      commit_scope: other.commit_scope,
      values: { note: "东门集合" },
    },
    409,
  );
}

async function custom(room) {
  const { host, first, path } = room;
  const body = "从星桥南门沿河步行到观星台";
  const article = await create(room, "article", { title: "步行路线", config: { body } });
  const relay = await create(room, "relay", { title: "南门同行", config: { capacity: 1 } });
  const { items } = await send(host, path + "/activities");
  verify(items.length === 2 && items.every((item) => !item.open), "新通用板块没有默认关闭");
  for (const board of [article, relay]) await edit(host, board, { open: true });
  await plan(room, article, relay);
  const page = await admit(room, [article, relay]);
  verify(
    page.slots[0].instance_id === relay.id && page.slots[1].instance_id === article.id,
    "自定义活动未按指定顺序展示入口",
  );
  verify(page.entrances?.people === false && page.entrances.profile === false, "找人或画像未关");
  verify(page.phases.length === 2 && page.current_phase === "route", "自定义两步安排不符");
  verify(page.main.button.activity_id === article.id, "第一步主按钮没有指向路线图文");
  verify((await view(first, article)).content?.body === body, "成员读取的路线有误");
  const route = path + "/phases/switch";
  const next = { revision: page.phase_version, phase_id: "meet" };
  await send(first, route, "POST", 404, next);
  await send(host, route, "POST", 200, next);
  const live = await home(room);
  verify(
    live.current_phase === "meet" && live.main.button.activity_id === relay.id,
    "第二步未切到接龙",
  );
  await signUp(room, relay);
}

async function run(people, title, scenario, template = empty) {
  const room = await section(title + "建场", () => draft(people, title, template));
  await section(title, () => scenario(room));
  await section(title + "结束", () => finish(room));
  room.step(title + " · 建场、发布、两人入场、现场操作、结束和拒绝新报名");
}

export async function verifyFiveEvents(runtime) {
  const client = runtime ?? (await import("../http.mjs"));
  const people = await section("五场活动注册", () => actors(client));
  await run(people, "观星讲座", lecture, conference);
  await run(people, "个人摄影比赛", photography);
  await run(people, "星桥篮球赛", basketball);
  await run(people, "找搭子休闲局", partners);
  await run(people, "自定义观星夜", custom);
  await run(people, "换赛制加测", (room) => photography(room, true));
  await run(people, "搭档打卡加测", (room) => partners(room, true));
}
