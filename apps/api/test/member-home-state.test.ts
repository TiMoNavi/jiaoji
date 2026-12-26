import { expect, test, vi } from "vitest";
import { field, memberRequest, read, scene, session } from "./member-home-samples";

test("空白、草稿和有发布版都能用普通功能，找人保留本场入口，不返回任何候选", async () => {
  const { sources, event, activity } = scene("forum");
  event.current_phase = "panel";
  activity.modules = [field("schedule"), field("checkin"), field("tasks")];
  const enabled = vi.spyOn(sources.assistants, "matchEnabled");
  const empty = await read(sources);
  expect(empty.recommend).toMatchObject({
    action: "start",
    return_to: { event_id: event.id, via: "talk" },
  });
  expect(enabled).toHaveBeenCalledWith(memberRequest);
  sources.profiles.home = async () => ({ state: "draft" });
  const draft = await read(sources);
  expect(draft.profile).toMatchObject({ action: "resume", state: "draft" });
  expect(draft.recommend).toMatchObject({ state: "locked", action: "resume" });
  sources.profiles.home = async () => ({ state: "published" });
  const live = await read(sources);
  expect(live.profile).toMatchObject({ action: "page", state: "published" });
  expect(live.recommend).toMatchObject({ action: "talk", state: "available", return_to: null });
  expect(new Set([empty.profile.label, draft.profile.label, live.profile.label]).size).toBe(3);
  expect(empty.slots).toEqual(live.slots);
  expect(empty.main).toEqual(live.main);
  expect(empty.recommend).not.toHaveProperty("candidates");
  sources.assistants.matchEnabled = async () => ({ enabled: false });
  expect((await read(sources)).recommend.action).toBe("discover");
  sources.assistants.matchEnabled = async () => {
    throw new Error("暂时不可用");
  };
  const degraded = await read(sources);
  expect(degraded.issues).toContain("assistants");
  expect(degraded.recommend.action).toBe("discover");
});

test("报名段沿用发布版，撤回后重新显示锁，不把草稿标为发布", async () => {
  const { sources, activity } = scene();
  activity.modules = [field("schedule")];
  sources.profiles.home = async () => ({ state: "published" });
  const live = await read(sources);
  expect(live.main.button.label).toBe("查看我的画像");
  expect(live.main.steps[1].progress).toBe("done");
  sources.profiles.home = async () => ({ state: "draft" });
  const draft = await read(sources);
  expect(draft.main.button.label).toBe("继续做画像");
  expect(draft.main.steps[1].progress).toBe("pending");
  expect(draft.recommend.state).toBe("locked");
});

test("组队未签到不打勾，入队也不代表已完成分工或已交件", async () => {
  const { sources, event, activity } = scene();
  event.current_phase = "team";
  activity.modules = [field("checkin"), field("team", "completed"), field("board")];
  const team = await read(sources);
  expect(team.main.steps.map((step) => step.progress)).toEqual(["pending", "done", "suggested"]);
  expect(team.recommend.via).toBe("team");
  event.current_phase = "build";
  expect((await read(sources)).main.steps.map((step) => step.progress)).toEqual([
    "done",
    "suggested",
    "pending",
  ]);
  activity.modules = [field("team"), field("board", "blocked")];
  expect((await read(sources)).main.button.target).toBe("team");
});

test("手动提前路演仍须按投票时间、投票资格和公布状态判断，关闭比赛回看作品", async () => {
  const { sources, event, activity } = scene();
  event.current_phase = "demo";
  const contest = field("contest", "upcoming");
  contest.opens_at = "2031-09-16T08:30:00.000Z";
  activity.modules = [field("board"), contest];
  expect((await read(sources)).main.button.label).toBe("查看开放时间");
  activity.modules = [field("contest", "blocked")];
  expect((await read(sources)).main.button.label).toBe("查看参与条件");
  activity.modules = [field("contest", "readonly")];
  expect((await read(sources)).main.button.label).toBe("看结果");
  activity.modules = [field("board", "readonly"), field("contest", "closed")];
  const fallback = await read(sources);
  expect(fallback.main.button).toEqual({ label: "看作品", target: "board" });
  expect(fallback.main.headline).not.toContain("投票");
  expect(fallback.slots[3]?.focus).toBe(true);
  expect(fallback.slots[4]).toMatchObject({ status: "closed", activity: null, focus: false });
});

test("实际任务数和抽奖资格来自本人记录，待确认不能写成打卡完成", async () => {
  const { sources, event, activity } = scene("casual");
  event.current_phase = "group";
  activity.modules = [field("tasks"), field("lottery", "blocked")];
  const pending = await read(sources);
  expect(pending.slots[5]?.detail).toBe("0 / 1");
  expect(pending.main.steps[2].progress).toBe("pending");
  expect(pending.slots[6]?.activity).toMatchObject({ eligible: false });
  event.current_phase = "free";
  activity.modules = [field("tasks", "completed"), field("lottery")];
  expect((await read(sources)).slots[5]?.detail).toBe("1 / 1");
});

test("相册关闭回广场看总结，广场也关闭改看公告或基础安排，不突出未启用的入口", async () => {
  const { sources, event } = scene("casual");
  event.current_phase = "after";
  event.settings.album.enabled = false;
  expect((await read(sources)).main.button).toEqual({ label: "看总结", target: "plaza" });
  event.settings.plaza.enabled = false;
  const blank = await read(sources);
  expect(blank.main.button.target).toBe("info");
  expect(blank.slots.every((slot) => slot.status === "closed" && !slot.focus)).toBe(true);
  event.announcement = "开场前到纸桥馆";
  expect((await read(sources)).main.button.target).toBe("announcement");
});

test("仅主办方可发帖时成员仍可看广场，分享主线不再建议提交", async () => {
  const { sources, event } = scene("custom");
  event.current_phase = "wrap";
  event.settings.plaza.posting = "organizer";
  const home = await read(sources);
  expect(home.plaza).toEqual({ can_post: false, album: true });
  expect(home.main.button).toEqual({ target: "plaza", label: "看广场" });
  expect(home.main.headline).not.toContain("分享");
});

test("回顾只看本人历史，收件箱失败不能显示零请求", async () => {
  const { sources, event, activity } = scene();
  event.ended = activity.ended = true;
  event.current_phase = "after";
  sources.profiles.home = async () => ({ state: "published" });
  const pending = vi.spyOn(sources.contacts, "pending");
  const home = await read(sources);
  expect(pending).toHaveBeenCalledWith(memberRequest);
  expect(home.recommend).toMatchObject({ state: "history", action: "history" });
  expect(home.main.button.label).toBe("处理 2 个请求");
  sources.contacts.pending = async () => {
    throw new Error("不可用");
  };
  const retry = await read(sources);
  expect(retry.issues).toContain("contacts");
  expect(retry.main.button).toEqual({ label: "看收件箱", target: "inbox" });
});

test("旧晚宴仍用原键，不生成第五段，时区和手动倒计时均取活动服务", async () => {
  const { sources, event } = scene("academic");
  event.phases = event.phases.filter((item) => item.id !== "after");
  const last = event.phases.at(-1)!;
  last.id = event.current_phase = "dinner";
  last.label = "旧晚宴";
  delete last.guide;
  event.as_of = "2031-09-15T23:59:30.000Z";
  event.next_phase_at = "2031-09-16T01:00:00.000+01:00";
  event.time_zone = "Europe/London";
  const home = await read(sources);
  expect(home).toMatchObject({
    current_phase: "dinner",
    time_zone: event.time_zone,
    main: { remaining_seconds: 30 },
  });
  expect(home.phases).toHaveLength(4);
  expect(home.phases.at(-1)?.label).toBe("旧晚宴");
  expect(home.main.steps).toHaveLength(3);
});

test("按本人会场读当前和下个环节，空档不假造第六段，结束看回顾", async () => {
  const { sources, event, activity } = scene("academic");
  activity.modules = [field("schedule")];
  const current = session("枝叶观察");
  const next = session("纸桥交流");
  activity.schedule = { current, next, previous: null, upcoming: [next] };
  event.current_phase = "session";
  const reader = vi.spyOn(sources.activities, "home");
  const home = await read(sources, "?track=甲厅");
  expect(reader).toHaveBeenCalledWith({ ...memberRequest, track: "甲厅" });
  expect(home.schedule).toMatchObject({ mode: "current", current, next });
  event.phase_gap = true;
  expect((await read(sources, "?track=甲厅")).schedule).toEqual({ mode: "break", next });
  expect(JSON.stringify((await read(sources, "?track=乙厅")).schedule)).not.toContain("枝叶观察");
  event.ended = activity.ended = true;
  event.current_phase = "after";
  activity.schedule.previous = current;
  expect((await read(sources)).schedule).toMatchObject({ mode: "recap", previous: current });
});

test("会前看后两项，关闭日程回基础安排，完全空白时不编造日程", async () => {
  const { sources, event, activity } = scene();
  activity.modules = [field("schedule")];
  event.as_of = activity.as_of = "2031-09-15T21:00:00.000Z";
  activity.schedule.upcoming = [session("检票"), session("欢迎会")];
  expect((await read(sources)).schedule).toEqual({
    mode: "upcoming",
    upcoming: activity.schedule.upcoming,
  });
  activity.modules = [field("schedule", "closed")];
  expect((await read(sources)).schedule.mode).toBe("empty");
  event.info.agenda = [{ time: "入场后", title: "领取材料" }];
  expect((await read(sources)).schedule).toEqual({ mode: "basic", agenda: event.info.agenda });
});

test("按当前厅选择签到入口，不把其他厅的已签到当作本厅已签到", async () => {
  const { event, activity, sources } = scene("academic");
  event.current_phase = "checkin";
  const here = session("纸桥观察", "甲厅");
  activity.schedule.current = here;
  const other = field("checkin", "completed");
  const selected = field("checkin");
  if (selected.kind !== "checkin") throw new Error("签到样例错误");
  selected.item_id = here.target_id;
  activity.modules = [field("schedule"), other, selected];
  const home = await read(sources, "?track=甲厅");
  expect(home.slots[1]?.activity).toMatchObject({
    activity_id: selected.activity_id,
    checked_in: false,
  });
  expect(home.main.steps[2].progress).toBe("pending");
  expect(home.slots[1]?.detail).toBe("已签 1 场");
});

test("关闭后不再返回旧操作，未打开对话或收件箱时不查这些服务", async () => {
  const { event, activity, sources } = scene();
  event.current_phase = "team";
  const disabled = field("team");
  disabled.status = "closed";
  activity.modules = [field("schedule"), disabled];
  const enabled = vi.spyOn(sources.assistants, "matchEnabled");
  const inbox = vi.spyOn(sources.contacts, "pending");
  const home = await read(sources);
  expect(home.slots[2]).toMatchObject({ status: "closed", activity: null, focus: false });
  expect(home.main.button.target).toBe("info");
  expect(JSON.stringify(home)).not.toContain(disabled.activity_id);
  expect(enabled).not.toHaveBeenCalled();
  expect(inbox).not.toHaveBeenCalled();
});
