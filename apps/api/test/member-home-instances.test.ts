import { randomUUID } from "node:crypto";
import {
  blockDefinition,
  originalWidgetId,
  type WidgetInstance,
  EventPhase,
  type ActivityHomeModule,
  type PhaseGuide,
} from "@jiaoji/schema";
import { expect, it, vi } from "vitest";
import { field, read, scene } from "./member-home-samples";

it("没有到达首段时不借首段引导，结束后按活动给出的当前回顾定位", async () => {
  const { event, sources, activity, guide } = edition();
  const starts_at = "2031-09-16T03:00:20.000Z";
  event.phases[0]!.starts_at = event.next_phase_at = starts_at;
  event.current_phase = null;
  const waiting = await read(sources);
  expect(waiting.current_phase).toBeNull();
  expect(waiting.main.headline).not.toBe(guide.headline);
  expect(waiting.main.remaining_seconds).toBe(20);
  event.ended = activity.ended = true;
  event.phases.push(
    ...["first", "second"].map((id) => ({
      id,
      label: id,
      period: "after" as const,
      goal: "看记录",
      guide: { ...guide, headline: "回顾 " + id },
    })),
  );
  event.current_phase = "second";
  const recap = await read(sources);
  expect(recap.main.headline).toBe("回顾 second");
  expect(recap.recommend.via).toBe("history");
});

it("实例图标只覆盖自己的入口，没有设置的同类仍用说明里的图标", async () => {
  const { activity, sources } = scene();
  const first = field("tasks"),
    second = field("tasks");
  const icon = "M4 5h16v14H4z";
  activity.modules = [Object.assign(first, { icon }), second];
  const home = await read(sources);
  expect(home.slots.find((item) => item.instance_id === first.activity_id)?.icon).toBe(icon);
  expect(home.slots.find((item) => item.instance_id === second.activity_id)?.icon).toBe(
    blockDefinition("tasks").icon,
  );
});

it("旧场切换找人不改变八格，二级入口只保留本人现在能开的项目", async () => {
  const { event, sources, member, activity } = scene("casual");
  event.settings.entrances = { people: false };
  const open = await read(sources);
  expect(open.slots).toHaveLength(8);
  expect(open.secondary).toEqual(["album", "icebreaker"]);
  event.settings.entrances.hidden = ["icebreaker"];
  event.ended = activity.ended = true;
  expect((await read(sources)).secondary).toEqual(["album", "feedback"]);
  member.role = "organizer";
  event.settings.plaza.enabled = false;
  expect((await read(sources)).secondary).toEqual([]);
});

function edition() {
  const setup = scene("custom");
  const { event } = setup;
  const guide: PhaseGuide = {
    headline: "请到河岸工坊",
    button: { target: "info", label: "查看地点" },
    steps: [],
    via: "discover",
    focus: [],
  };
  event.phases = [{ id: "riverside", label: "纸桥工坊", goal: "一起画图", period: "live", guide }];
  event.current_phase = "riverside";
  event.next_phase_at = null;
  return { ...setup, guide };
}
function named(
  kind: ActivityHomeModule["kind"],
  title: string,
  status: ActivityHomeModule["status"] = "available",
) {
  return { ...field(kind, status), title };
}

it("单段无时间可设零步到五步，换段后使用新按钮；旧后缀不左右回顾", async () => {
  const { event, sources, guide, activity } = edition();
  const module = named("tasks", "纸桥搭建");
  activity.modules = [module];
  for (let length = 0; length <= 5; length++) {
    guide.steps = Array.from({ length }, (_, i) => ({
      label: "检查材料 " + (i + 1),
      target: "tasks",
      activity_id: module.activity_id,
    }));
    const home = await read(sources);
    expect(home.main.steps).toHaveLength(length);
    if (length) expect(home.main.steps.at(-1)?.progress).toBe("pending");
    expect(home.main.remaining_seconds).toBeNull();
  }
  event.phases.push(
    EventPhase.parse({ id: "after", label: "手工", period: "live", goal: "试验", guide }),
  );
  event.current_phase = "after";
  expect((await read(sources)).recommend.via).toBe("discover");
  event.phases[0]!.period = "after";
  event.current_phase = "riverside";
  expect((await read(sources)).recommend.via).toBe("history");
});

it("首次开放的通用板块和小组件按说明排列，手排后按保存顺序，重点跟随实例", async () => {
  const { event, sources, activity, guide } = edition();
  const route = field("article", "upcoming");
  const notice = field("article");
  const survey = field("survey");
  const poll = field("poll");
  const relay = field("relay");
  const draft = named("article", "未公开的路线", "closed");
  activity.modules = [relay, draft, route, poll, survey, notice];
  guide.focus_ids = [notice.activity_id];
  const initial = await read(sources);
  expect(initial.slots.slice(0, 7).every((slot) => slot.status === "closed")).toBe(true);
  expect(initial.slots.slice(7).map((slot) => slot.instance_id ?? slot.kind)).toEqual([
    "plaza",
    route.activity_id,
    notice.activity_id,
    survey.activity_id,
    poll.activity_id,
    relay.activity_id,
  ]);
  expect(JSON.stringify(initial)).not.toContain(draft.activity_id);
  event.settings.entrances = { hidden: ["icebreaker"] };
  expect((await read(sources)).slots).toEqual(initial.slots.slice(7));
  const order = [
    notice.activity_id,
    "plaza",
    poll.activity_id,
    relay.activity_id,
    route.activity_id,
    survey.activity_id,
  ];
  event.settings.entrances = { order };
  const saved = await read(sources);
  expect(saved.slots.map((slot) => slot.instance_id ?? slot.kind)).toEqual(order);
  for (const page of [initial, saved]) {
    expect(page.slots.filter((slot) => slot.focus).map((slot) => slot.instance_id)).toEqual([
      notice.activity_id,
    ]);
  }
});

it.each(["closed", "available"] as const)(
  "图文为 %s 时，旧场同类入口仍优先待办，其余排末尾",
  async (status) => {
    const { activity, sources, guide } = edition();
    const done = field("tasks", "completed");
    const pending = field("tasks");
    activity.modules = [done, field("article", status), pending];
    guide.button = { target: "tasks", label: "去打卡" };
    guide.focus_ids = [done.activity_id];
    const page = await read(sources);
    expect(page.slots[5]?.instance_id).toBe(pending.activity_id);
    expect(page.slots[7]?.kind).toBe("plaza");
    expect(page.slots.at(-1)).toMatchObject({ instance_id: done.activity_id, focus: true });
    expect(page.main.button.activity_id).toBe(pending.activity_id);
  },
);

it("两个同类入口按主办方顺序排，重点、进度与主按钮各自认实例", async () => {
  const { event, sources, activity, guide } = edition();
  const first = named("tasks", "工坊", "completed"),
    second = named("tasks", "工坊");
  const other = named("schedule", "路线图");
  const id = first.activity_id;
  activity.modules = [first, other, second];
  event.settings.entrances = { order: [second.activity_id, other.activity_id, id] };
  guide.steps = [first, second].map((item) => ({
    target: "tasks",
    activity_id: item.activity_id,
    label: "完成一项",
  }));
  guide.button = { target: "tasks", activity_id: id, label: "去工坊" };
  guide.focus_ids = [id];
  const home = await read(sources);
  expect(home.slots.slice(0, 3).map((slot) => slot.instance_id)).toEqual(
    event.settings.entrances.order,
  );
  expect(home.slots.slice(0, 3).map((slot) => slot.label)).toEqual([
    "工坊 · 1",
    "路线图",
    "工坊 · 2",
  ]);
  expect(home.slots.filter((slot) => slot.focus).map((slot) => slot.instance_id)).toEqual([id]);
  expect(home.main.steps.map((step) => step.progress)).toEqual(["done", "pending"]);
  expect(home.main.button).toMatchObject({ activity_id: id, label: "查打卡记录" });
  expect(home.slots[0]!.icon).toBe(blockDefinition("tasks").icon);
  first.status = "closed";
  first.title = "只给主办方的名称";
  const updated = await read(sources);
  expect(updated.main.button.target).toBe("info");
  expect(JSON.stringify(updated)).not.toContain(id);
  expect(JSON.stringify(updated)).not.toContain(first.title);
});

it("超过八个入口完整返回，关闭组件不带出编号或名称，破冰按指定实例启动", async () => {
  const { event, sources, guide, activity } = edition();
  activity.modules = Array.from({ length: 9 }, (_, i) => named("schedule", "工坊" + (i + 1)));
  const game = { id: randomUUID(), kind: "icebreaker" as const, title: "找共同点", open: true };
  const hidden = { ...game, id: randomUUID(), title: "未开放的玩法", open: false };
  const other = { ...game, id: randomUUID(), title: "三句介绍" };
  const all = activity.modules.map((item) => item.activity_id).reverse();
  event.settings.entrances = {
    widgets: [game, hidden, other],
    order: [...all, game.id, hidden.id, other.id],
  };
  guide.button = { target: game.kind, activity_id: other.id, label: "开始答题" };
  guide.focus_ids = [other.id];
  const home = await read(sources);
  expect(home.main.button).toEqual(guide.button);
  expect(home.slots.slice(0, 11).map((slot) => slot.instance_id)).toEqual([
    ...all,
    game.id,
    other.id,
  ]);
  expect(home.slots[10]?.focus).toBe(true);
  expect(JSON.stringify(home)).not.toContain(hidden.id);
  expect(JSON.stringify(home)).not.toContain(hidden.title);
  expect(home.entrances).toEqual({ profile: true, people: true });
});

it("已连接的队伍才是交件前的去处，失效时不能指向别的同类入口", async () => {
  const { activity, guide, sources } = edition();
  const first = field("team"),
    second = field("team");
  const board = field("board", "blocked");
  if (board.kind !== "board") throw new Error("缺少活动样例");
  board.team_activity_id = second.activity_id;
  activity.modules = [first, board, second];
  guide.button = { target: "board", label: "交件" };
  const home = await read(sources);
  expect(home.main.button).toEqual({
    target: "team",
    activity_id: second.activity_id,
    label: "先去组队",
  });
  expect(home.slots.filter((item) => item.focus).map((item) => item.instance_id)).toEqual([
    second.activity_id,
  ]);
  second.status = "closed";
  const blocked = await read(sources);
  expect(blocked.main.button).toEqual({ target: "board", label: "查看参与条件" });
  expect(JSON.stringify(blocked)).not.toContain(second.activity_id);
});

it("开关相互独立，两个都关时不读取画像，活动助手仍可问活动", async () => {
  const { event, sources, guide } = edition();
  const profile = vi.spyOn(sources.profiles, "home").mockResolvedValue({ state: "published" });
  guide.button = { target: "profile", label: "完善画像" };
  guide.steps = [guide.button, { target: "recommend", label: "找同伴" }];
  event.settings.entrances = { profile: false, people: false };
  const off = await read(sources);
  expect(profile).not.toHaveBeenCalled();
  expect(off.issues).not.toContain("profiles");
  expect(off.assistants).toEqual({ people: false, activity: true });
  expect(off.recommend.return_to).toBeNull();
  expect(off.phases[0]?.goal).toBe("");
  expect(JSON.stringify(off.main)).not.toMatch(/profile|recommend|完善画像|找同伴/);
  event.settings.entrances = { profile: false, people: true };
  const people = await read(sources);
  expect(people.profile.state).toBe("unavailable");
  expect(people.recommend.state).toBe("available");
  event.settings.entrances = { profile: true, people: false };
  const own = await read(sources);
  expect(own.profile.state).toBe("published");
  expect(own.main.button.target).toBe("profile");
  expect(own.assistants?.people).toBe(false);
  expect(own.main.steps[1]?.target).toBe("info");
});

it("读取中途主办方关闭入口时重读并移除旧的推荐状态", async () => {
  const { event, sources } = edition();
  const next = {
    ...event,
    settings: { ...event.settings, entrances: { profile: false, people: false } },
  };
  vi.spyOn(sources.events, "memberHome")
    .mockResolvedValueOnce({ event })
    .mockResolvedValue({ event: next });
  const profile = vi.spyOn(sources.profiles, "home").mockResolvedValue({ state: "published" });
  const home = await read(sources);
  expect(profile).toHaveBeenCalledTimes(1);
  expect(home.entrances).toEqual(next.settings.entrances);
  expect(home.assistants?.people).toBe(false);
  expect(home.profile.state).toBe("unavailable");
});

it("跨来源编号重合或无法核对时不给出错误组件，大小写不能绕过", async () => {
  const { event, sources, activity, guide } = edition();
  const board = named("tasks", "找街巷", "closed");
  const clash = {
    id: board.activity_id.toUpperCase(),
    kind: "icebreaker" as const,
    title: "重号组件",
    open: true,
  };
  activity.modules = [board];
  event.settings.entrances = { widgets: [clash] };
  guide.button = { activity_id: clash.id, target: clash.kind, label: "玩游戏" };
  const home = await read(sources);
  expect(home.main.button.target).toBe("info");
  expect(JSON.stringify(home)).not.toMatch(/重号组件|玩游戏/);
  expect(JSON.stringify(home).toLowerCase()).not.toContain(board.activity_id);
  board.status = "available";
  expect(
    (await read(sources)).slots.find((item) => item.instance_id === board.activity_id)?.kind,
  ).toBe("tasks");
  sources.activities.home = async () => {
    throw new Error("暂时离线");
  };
  expect(JSON.stringify(await read(sources))).not.toContain("重号组件");
});

function channels() {
  const { event, sources, guide, member } = edition();
  const first: WidgetInstance = {
    kind: "plaza",
    id: originalWidgetId("plaza"),
    title: "只读广场",
    open: true,
    posting: "organizer",
  };
  const more = { ...first, id: randomUUID(), posting: "members" as const, title: "自由交流" };
  const album: WidgetInstance = {
    kind: "album",
    id: randomUUID(),
    title: "本次相册",
    open: true,
    source_id: first.id,
  };
  event.settings.entrances = {
    widgets: [more, first, album],
    order: [more.id, first.id, album.id],
  };
  guide.button = { target: "plaza", label: "看原件" };
  return { event, sources, member, first, more, album };
}
it("广场发帖权限独立，关闭指定来源后相册不借另一份，旧引导也不指向新入口", async () => {
  const { event, sources, member, first, more, album } = channels();
  const page = await read(sources);
  expect(page.slots).toMatchObject([
    { instance_id: more.id, can_post: true },
    { instance_id: first.id, can_post: false },
    { instance_id: album.id },
  ]);
  expect(page.main.button.activity_id).toBe(first.id);
  expect(page.plaza.can_post).toBe(false);
  member.duties = ["admin"];
  expect((await read(sources)).slots[1]?.can_post).toBe(true);
  first.open = false;
  const closed = await read(sources);
  expect(closed.main.button.target).toBe("info");
  expect(closed.slots.map((entry) => entry.instance_id)).toEqual([more.id]);
  for (const hidden of [first, album]) {
    expect(JSON.stringify(closed)).not.toContain(hidden.id);
    expect(JSON.stringify(closed)).not.toContain(hidden.title);
  }
  album.source_id = more.id;
  expect((await read(sources)).slots.map((entry) => entry.instance_id)).toEqual([
    more.id,
    album.id,
  ]);
  event.settings.plaza.enabled = false;
  expect((await read(sources)).slots).toEqual([]);
});

it("反馈只在活动结束后给参加者看，配置多份时互不替代", async () => {
  const { event, sources, member, activity } = edition();
  const first: WidgetInstance = {
    kind: "feedback",
    id: randomUUID(),
    title: "下午评价",
    open: true,
  };
  const second = { ...first, id: randomUUID(), title: "上午评价" };
  event.settings.entrances = { widgets: [first, second], order: [second.id, first.id] };
  const ids = async () =>
    (await read(sources)).slots.map((entry) => entry.instance_id).filter(Boolean);
  expect(await ids()).toEqual([]);
  event.ended = activity.ended = true;
  expect(await ids()).toEqual([second.id, first.id]);
  first.open = false;
  expect(await ids()).toEqual([second.id]);
  member.role = "organizer";
  expect(await ids()).toEqual([]);
});
