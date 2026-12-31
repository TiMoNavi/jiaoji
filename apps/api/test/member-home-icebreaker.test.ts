import { expect, test, vi } from "vitest";
import {
  ACTIVITY_KINDS,
  EventTemplateId,
  eventTemplate,
  initialBoards,
  type MemberHome,
} from "@jiaoji/schema";
import { field, read, scene } from "./member-home-samples";
import { historicalScene } from "./member-home-historical";

function icebreak() {
  const fixture = scene("casual");
  fixture.event.current_phase = "icebreak";
  fixture.event.settings.plaza.enabled = false;
  return fixture;
}

function expectGame(page: MemberHome) {
  expect(page.main.headline).toContain("新朋友");
  expect(page.main.button).toEqual({ label: "玩破冰问答", target: "icebreaker" });
  for (const step of page.main.steps.slice(1)) {
    expect(step).toMatchObject({ target: "icebreaker", progress: "suggested" });
  }
}

test.each(["empty", "draft", "published"] as const)(
  "画像状态 %s 时，开放前、可签到和已签到都能玩破冰问答",
  async (state) => {
    const { activity, sources } = icebreak();
    sources.profiles.home = async () => ({ state });
    const match = vi.spyOn(sources.assistants, "matchEnabled");
    const opens_at = "2031-09-16T06:30:00.000Z";
    for (const status of ["upcoming", "available", "completed"] as const) {
      activity.modules = [
        { ...field("checkin", status), ...(status === "upcoming" && { opens_at }) },
      ];
      const home = await read(sources);
      expectGame(home);
      expect(home.slots[1]).toMatchObject({ status, focus: true });
      expect(home.main.steps[0]).toMatchObject({
        target: "checkin",
        progress: status === "completed" ? "done" : "pending",
      });
      if (status === "upcoming") {
        expect(home.slots[1]?.detail).toContain("14:30");
        expect(home.slots[1]?.activity?.actions).toEqual(["view"]);
      }
    }
    expect(match).toHaveBeenCalledTimes(3);
  },
);

test("没有开启签到和广场、服务中断时也能玩，不显示未核实的入口或假进度", async () => {
  const { activity, sources } = icebreak();
  activity.modules = [field("checkin", "closed")];
  const closed = await read(sources);
  expect(closed.slots.every((item) => !item.focus && item.status === "closed")).toBe(true);
  sources.activities.home = sources.profiles.home = async () => {
    throw new Error("临时离线");
  };
  const offline = await read(sources);
  expect(offline.issues).toEqual(expect.arrayContaining(["activities", "profiles"]));
  for (const home of [closed, offline]) {
    expectGame(home);
    expect(home.main.steps[0]).toMatchObject({ target: "icebreaker", progress: "suggested" });
    expect(JSON.stringify(home.main)).not.toMatch(/签到|广场/);
  }
});

function checkActions(page: MemberHome) {
  const actions = [...page.main.steps, page.main.button].map((entry) => entry.target);
  for (const slot of page.slots.filter((item) => item.status === "closed")) {
    expect(actions).not.toContain(slot.kind);
    expect(slot.focus).toBe(false);
  }
  if (!page.plaza.album) expect(actions).not.toContain("album");
}

test("新休闲局只开签到时，五段主线、按钮和焦点都能沿用模板，无需改道", async () => {
  const { activity, event, sources } = scene("casual");
  const template = eventTemplate("casual");
  const boards = initialBoards(template);
  event.settings.plaza.posting = template.setup.posting;
  event.settings.album.enabled = template.setup.album;
  expect(boards.map((item) => item.kind)).toEqual(["checkin"]);
  activity.modules = boards.map(({ kind }) => field(kind));
  for (const phase of event.phases) {
    event.current_phase = phase.id;
    event.ended = activity.ended = phase.period === "after";
    const guide = phase.guide!;
    expect(JSON.stringify(guide)).not.toMatch(/打卡|抽奖|tasks|lottery/);
    const home = await read(sources);
    expect(home.plaza).toEqual({ can_post: true, album: true });
    expect(home.main).toMatchObject({
      headline: guide.headline,
      button: guide.button,
      steps: guide.steps,
    });
    expect(home.slots.filter((slot) => slot.focus).map((slot) => slot.kind)).toEqual(guide.focus);
    checkActions(home);
  }
});

test("新休闲局后来加了打卡和抽奖，入口能用，已排好的主线不变", async () => {
  const { activity, event, sources } = scene("casual");
  activity.modules = [field("checkin", "completed")];
  for (const id of ["group", "free"]) {
    event.current_phase = id;
    const before = await read(sources);
    activity.modules.push(field("tasks"), field("lottery"));
    const after = await read(sources);
    expect(after.main).toEqual(before.main);
    for (const kind of ["tasks", "lottery"]) {
      expect(after.slots.find((slot) => slot.kind === kind)).toMatchObject({
        status: "available",
        focus: false,
        activity: { actions: expect.arrayContaining(["view"]) },
      });
    }
    activity.modules = activity.modules.slice(0, 1);
  }
});

test("收尾时保留已开的抽奖，不再提示去看关闭的广场或打卡记录", async () => {
  const { activity, event, sources } = historicalScene("casual");
  event.settings.plaza.enabled = false;
  event.current_phase = "free";
  activity.modules = [field("lottery")];
  const page = await read(sources);
  expect(page.main.button.target).toBe("lottery");
  expect(JSON.stringify(page.main)).not.toMatch(/分享|照片|打卡/);
  checkActions(page);
});

test.each(EventTemplateId.options)("%s 五个时段的步骤和按钮都绕过关闭的入口", async (template) => {
  const { event, activity, sources } = scene(template);
  for (const phase of event.phases) {
    event.current_phase = phase.id;
    for (const kind of [...ACTIVITY_KINDS, "plaza", "album"]) {
      event.settings.plaza.enabled = kind !== "plaza";
      event.settings.album.enabled = kind !== "album";
      activity.modules = ACTIVITY_KINDS.map((key) =>
        field(key, key === kind ? "closed" : "available"),
      );
      checkActions(await read(sources));
    }
  }
});
