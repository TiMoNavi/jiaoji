import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { AppError } from "@jiaoji/server";
import { field, read, scene, visit } from "./member-home-samples";

function cancellationScene() {
  const data = scene();
  const { event } = data;
  event.status = "published";
  event.announcement = "旧公告";
  const cancelled = {
    ...event,
    status: "cancelled" as const,
    cancellation: { at: event.as_of, reason: "临时闭馆" },
    ended: true,
  };
  return { ...data, cancelled };
}

it("活动取消后先核对本次入场，只返回取消说明，不再查询其他入口", async () => {
  const { sources, cancelled, member } = cancellationScene();
  sources.events.memberHome = vi.fn(async () => ({ event: cancelled }));
  const reads = [
    vi.spyOn(sources.activities, "home"),
    vi.spyOn(sources.notifications, "summary"),
    vi.spyOn(sources.profiles, "home"),
    vi.spyOn(sources.contacts, "pending"),
    vi.spyOn(sources.assistants, "matchEnabled"),
  ];
  const home = await read(sources, "?track=甲厅");
  expect(home).toMatchObject({
    status: "cancelled",
    ended: true,
    track: null,
    cancellation: cancelled.cancellation,
    slots: [],
    assistants: null,
    entrances: { profile: false, people: false },
    notifications: null,
    main: { headline: "活动已取消", steps: [] },
    poster: { title: cancelled.info.title, poster_id: null },
  });
  expect(JSON.stringify(home)).not.toMatch(/旧公告|纸桥馆|集合点|甲厅/);
  vi.spyOn(sources.signups, "membership")
    .mockResolvedValueOnce({ member })
    .mockResolvedValueOnce({ member: null });
  expect((await visit(sources)).status).toBe(404);
  for (const read of reads) expect(read).not.toHaveBeenCalled();
});

it.each([false, true])("等候期间取消，现场已拒绝 %s 时都不得交付先前的资料", async (denied) => {
  const { sources, event, cancelled, activity } = cancellationScene();
  activity.modules = [field("tasks")];
  if (denied)
    sources.activities.home = async () => {
      throw new AppError("not_found", "已关闭");
    };
  vi.spyOn(sources.events, "memberHome")
    .mockResolvedValueOnce({ event })
    .mockResolvedValue({ event: cancelled });
  const home = await read(sources);
  expect(home.status).toBe("cancelled");
  expect(JSON.stringify(home)).not.toMatch(/旧公告|纸桥馆|集合点|现场记录/);
});

it.each(["draft", "waitlisted"])("状态为 %s 时不能查询任何现场信息", async (state) => {
  const { event, member, sources } = scene();
  if (state === "draft") event.status = "draft";
  else member.state = state;
  const activities = vi.spyOn(sources.activities, "home");
  const result = await visit(sources);
  expect(result.status).toBe(404);
  expect(activities).not.toHaveBeenCalled();
});

it("待定、手动两种无日期活动分开传递，定下时间后重读当前场次", async () => {
  const { event, sources } = scene();
  const latest = { ...event, info: { ...event.info } };
  event.info.starts_at = event.info.ends_at = null;
  event.info.time_pending = true;
  expect((await read(sources)).poster.time_pending).toBe(true);
  event.info.time_pending = false;
  event.info.untimed = true;
  expect((await read(sources)).poster.untimed).toBe(true);
  const activities = vi.spyOn(sources.activities, "home");
  vi.spyOn(sources.events, "memberHome")
    .mockResolvedValueOnce({ event })
    .mockResolvedValue({ event: latest });
  expect((await read(sources)).poster.starts_at).toBe(latest.info.starts_at);
  expect(activities).toHaveBeenCalledTimes(2);
});

it.each(["steps", "focus_ids", "focus"])(
  "仅 %s 引用失效时保留可用按钮，去掉隐藏名称",
  async (where) => {
    const { event, sources, activity } = scene();
    const hidden = randomUUID();
    const open = field("article");
    activity.modules = [open];
    event.phases[0]!.guide = {
      headline: "私有名称",
      button: { target: "article", activity_id: open.activity_id, label: "看路线" },
      steps:
        where === "steps" ? [{ label: "私有名称", target: "article", activity_id: hidden }] : [],
      focus_ids: where === "focus_ids" ? [hidden] : [],
      focus: where === "focus" ? ["tasks"] : [],
      via: "discover",
    };
    const home = await read(sources);
    expect(home.main.headline).toBe("看路线");
    expect(home.main.button.activity_id).toBe(open.activity_id);
    expect(JSON.stringify(home)).not.toContain("私有名称");
    expect(JSON.stringify(home)).not.toContain(hidden);
  },
);
