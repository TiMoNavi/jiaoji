import { expect, test, vi } from "vitest";
import { memberRequest, read, scene } from "./member-home-samples";

const query = { ...memberRequest, include_activity: true, selected_event: true };
const closed = { people: false, activity: false };

test("主线没有对话也读取本场两项开关，缺画像不拦活动问答", async () => {
  const { sources, event } = scene();
  const check = vi.spyOn(sources.assistants, "matchEnabled");
  check.mockResolvedValue({ enabled: true, activity: true });
  for (const state of ["empty", "draft", "published"] as const) {
    sources.profiles.home = async () => ({ state });
    const home = await read(sources);
    expect(home.assistants).toEqual({ people: state === "published", activity: true });
    expect(home.issues).not.toContain("assistants");
    expect(home.event_id).toBe(event.id);
    expect(check).toHaveBeenLastCalledWith(query);
  }
  expect(check).toHaveBeenCalledTimes(3);
});

test("重读时立即反映关闭，提前回顾保持有效问答，自然结束不再开启新提问", async () => {
  const { sources, event, activity } = scene("forum");
  sources.profiles.home = async () => ({ state: "published" });
  event.current_phase = "panel";
  const check = vi.spyOn(sources.assistants, "matchEnabled");
  check.mockResolvedValue({ enabled: true, activity: false });
  const people = await read(sources);
  expect(people.assistants).toEqual({ people: true, activity: false });
  expect(people.recommend.action).toBe("talk");
  check.mockResolvedValue({ enabled: false, activity: true });
  const questions = await read(sources);
  expect(questions.assistants).toEqual({ people: false, activity: true });
  expect(questions.recommend.action).toBe("discover");
  event.current_phase = "after";
  const early = await read(sources);
  expect(early.assistants?.activity).toBe(true);
  expect(early.recommend.action).toBe("history");
  event.ended = activity.ended = true;
  const ended = await read(sources);
  expect(ended.assistants).toEqual(closed);
  expect(ended.issues).not.toContain("assistants");
  expect(ended.recommend.action).toBe("history");
  expect(check).toHaveBeenCalledTimes(3);
});

test("旧助手缺问答字段时不猜测权限，连接超时也只影响助手", async () => {
  const { sources, event } = scene("forum");
  event.current_phase = "panel";
  sources.profiles.home = async () => ({ state: "published" });
  const check = vi.spyOn(sources.assistants, "matchEnabled");
  check.mockResolvedValueOnce({ enabled: true }).mockRejectedValueOnce(new Error("模拟超时"));
  for (let attempt = 0; attempt < 2; attempt++) {
    const home = await read(sources);
    expect(home.assistants).toBeNull();
    expect(home.issues).toEqual(["assistants"]);
    expect(home.recommend.action).toBe("discover");
    expect(home.notifications?.unread_count).toBe(3);
  }
});

test("助手一直不返回时主页在等待上限内降级，不推断已关闭", async () => {
  const { sources } = scene();
  vi.useFakeTimers();
  try {
    sources.assistants.matchEnabled = () => new Promise(() => {});
    const page = read(sources);
    await vi.advanceTimersByTimeAsync(5000);
    const home = await page;
    expect(home.assistants).toBeNull();
    expect(home.issues).toContain("assistants");
  } finally {
    vi.useRealTimers();
  }
});

test("画像状态暂不可读时保留已核实的活动问答，不展示可直接找人", async () => {
  const { sources } = scene();
  sources.profiles.home = async () => {
    throw new Error("画像来源暂不可用");
  };
  sources.assistants.matchEnabled = async () => ({ enabled: true, activity: true });
  const home = await read(sources);
  expect(home.assistants).toEqual({ people: false, activity: true });
  expect(home.issues).toEqual(["profiles"]);
  expect(home.recommend).toMatchObject({ state: "unavailable", action: "retry" });
});

test("真实找人权限未开启，仍能区分先完善画像和主办方关闭", async () => {
  const { sources } = scene();
  for (const state of ["empty", "draft"] as const) {
    sources.profiles.home = async () => ({ state });
    for (const people_enabled of [true, false]) {
      sources.assistants.matchEnabled = async () => ({
        enabled: false,
        activity: true,
        people_enabled,
      });
      const home = await read(sources);
      expect(home.assistants).toEqual({ people: false, activity: true, people_enabled });
      expect(home.recommend.state).toBe("locked");
      expect(home.profile.state).toBe(state);
    }
  }
  sources.profiles.home = async () => ({ state: "published" });
  expect((await read(sources)).assistants).toEqual({ people: false, activity: true });
});
