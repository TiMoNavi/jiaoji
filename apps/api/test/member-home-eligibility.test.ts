import { expect, test } from "vitest";
import type { ActivityHomeSession } from "@jiaoji/schema";
import { field, read, scene, session } from "./member-home-samples";
import { historicalScene } from "./member-home-historical";

test("队伍入口仅接受本次明确可招募的本人队伍，旧响应、缺口取消或满员都回到发现", async () => {
  const { sources, activity, event } = scene();
  event.current_phase = "team";
  const mine = field("team", "completed");
  if (mine.kind !== "team") throw Error("组队样例错误");
  activity.modules = [mine];
  expect((await read(sources)).recommend.return_to).toEqual({ event_id: event.id, via: "team" });
  mine.can_find_teammates = false;
  expect((await read(sources)).recommend.return_to).toEqual({
    event_id: event.id,
    via: "discover",
  });
  sources.profiles.home = async () => ({ state: "published" });
  expect((await read(sources)).recommend.action).toBe("discover");
  delete mine.can_find_teammates;
  expect((await read(sources)).recommend.action).toBe("discover");
  mine.can_find_teammates = true;
  mine.remaining = 0;
  expect((await read(sources)).recommend.action).toBe("discover");
  mine.remaining = 1;
  mine.closes_at = event.as_of;
  expect((await read(sources)).recommend.action).toBe("discover");
  mine.closes_at = null;
  mine.joined = false;
  expect((await read(sources)).recommend.action).toBe("discover");
  mine.joined = true;
  activity.modules = [field("team"), mine];
  const ready = await read(sources);
  expect(ready.slots[2]?.activity?.activity_id).toBe(mine.activity_id);
  expect(ready.recommend.action).toBe("team");
  mine.status = "closed";
  expect((await read(sources)).recommend.action).toBe("discover");
});

function hall(item: ActivityHomeSession, checked = false) {
  const checkin = field("checkin", checked ? "completed" : "available");
  if (checkin.kind !== "checkin") throw Error("签到样例错误");
  return { ...checkin, item_id: item.target_id, schedule_id: item.activity_id };
}

const schedule = (item: ActivityHomeSession) => ({
  ...field("schedule"),
  activity_id: item.activity_id,
});

test("本厅没有签到或已关闭时不借别厅的扫码入口或完成进度，全场签到仍可用", async () => {
  const { sources, activity, event } = scene("academic");
  event.current_phase = "checkin";
  const here = session("纸桥制作");
  const nextDoor = { ...session("折纸", "乙厅"), activity_id: here.activity_id };
  const other = hall(nextDoor, true);
  const local = hall(here);
  activity.schedule.current = here;
  activity.modules = [schedule(here), other];
  const page = () => read(sources, "?track=甲厅");
  const absent = await page();
  expect(absent.slots[1]).toMatchObject({ status: "closed", activity: null });
  expect(absent.main.steps[2]).toMatchObject({ target: "info", progress: "suggested" });
  expect(JSON.stringify(absent.main)).not.toContain("签到");
  expect(JSON.stringify(absent)).not.toContain(other.activity_id);
  activity.modules = [schedule(here), hall(nextDoor), { ...local, status: "closed" }];
  expect((await page()).slots[1]?.activity).toBeNull();
  const general = field("checkin");
  activity.modules.push(general);
  expect((await page()).slots[1]?.activity).toEqual(general);
  activity.modules.push(local);
  expect((await page()).slots[1]?.activity).toEqual(local);
  expect((await page()).slots[1]?.detail).toBe("分场签到");
  activity.schedule.current = nextDoor;
  activity.modules = [schedule(here), other, local];
  const moved = await read(sources, "?track=乙厅");
  expect(moved.slots[1]?.activity).toEqual(other);
  expect(moved.main.steps[2]!.progress).toBe("done");
  expect(JSON.stringify(moved)).not.toContain(local.activity_id);
});

test("并行多份日程同号环节不串门，空档不回用旧环节，关闭日程后不保留该签到", async () => {
  const { sources, activity, event } = scene("academic");
  event.current_phase = "checkin";
  const here = session("手工");
  const other = { ...session("设计", "乙厅"), target_id: here.target_id };
  const scan = hall(here);
  const hereSchedule = schedule(here);
  activity.schedule.current = here;
  activity.modules = [schedule(other), hereSchedule, hall(other, true), scan];
  const page = () => read(sources, "?track=甲厅");
  const present = await page();
  expect(present.slots[0]?.activity?.activity_id).toBe(here.activity_id);
  expect(present.slots[1]?.activity).toEqual(scan);
  activity.schedule.current = null;
  activity.schedule.previous = here;
  expect((await page()).slots[1]?.activity).toBeNull();
  activity.schedule.next = other;
  expect((await page()).slots[1]?.activity).toBeNull();
  activity.schedule.next = here;
  expect((await page()).slots[1]?.activity).toEqual(scan);
  hereSchedule.status = "closed";
  const changed = await page();
  expect(changed.slots[1]?.activity).toBeNull();
  expect(JSON.stringify(changed.schedule)).not.toContain(here.activity_id);
});

test("提前切段不能跳过板块时间，按活动时区显示开放时间，到点后再看本人资格", async () => {
  const { sources, activity, event } = historicalScene("casual");
  event.current_phase = "group";
  const opens_at = "2031-09-16T06:30:00.000Z";
  const waitingKinds = ["checkin", "board", "tasks", "lottery"] as const;
  activity.modules = waitingKinds.map((kind) => ({
    ...field(kind),
    status: "upcoming",
    opens_at,
  }));
  const waiting = await read(sources);
  expect(waiting.main.button).toEqual({ label: "查看开放时间", target: "tasks" });
  for (const slot of waiting.slots.filter((slot) => slot.status === "upcoming")) {
    expect(slot.detail).toContain("14:30");
    expect(slot.activity?.opens_at).toBe(opens_at);
    expect(slot.activity?.actions).toEqual(["view"]);
  }
  event.as_of = activity.as_of = opens_at;
  activity.modules = [field("tasks", "blocked")];
  expect((await read(sources)).main.button.label).toBe("查看参与条件");
});

test("抽奖有可见结果时，未中奖本人也可看奖单，不能用查资格代替结果", async () => {
  const { sources, activity, event } = historicalScene("casual");
  event.current_phase = "free";
  const lottery = field("lottery", "readonly");
  lottery.actions.push("results");
  activity.modules = [lottery];
  const home = await read(sources);
  expect(home.slots[6]?.detail).toBe("看结果");
  expect(home.main.button).toEqual({ label: "看奖单", target: "lottery" });
});
