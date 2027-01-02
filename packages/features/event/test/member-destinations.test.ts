import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  type MemberHome,
  type MemberHomeSlot,
  originalWidgetId,
  resolveEventSettings,
} from "@jiaoji/schema";
import { splitSlots } from "../src/member/tools";
import { destination } from "../src/member/destination";
import { panelPath, external, panelTitle, titleFor } from "../src/member/navigation";
import { moduleFor, secondaryEntries } from "../src/member/entries";
import { invitationSections } from "../src/event-tabs";
import { refreshDelay } from "../src/member/time";

function slot(label: string, status: MemberHomeSlot["status"] = "available"): MemberHomeSlot {
  const id = randomUUID();
  return {
    kind: "team",
    instance_id: id,
    label,
    detail: "看队伍",
    status,
    focus: false,
    activity: {
      activity_id: id,
      title: label,
      kind: "team",
      status: status === "unavailable" ? "closed" : status,
      actions: ["view"],
    },
  };
}
const address = "https://venue.invalid/e/PAPER?from=invitation";
function home(...slots: MemberHomeSlot[]) {
  return {
    event_id: randomUUID(),
    slots,
    secondary: [],
    entrances: { profile: true, people: true },
    profile: { action: "page" },
    recommend: { state: "available", via: "discover" },
    assistants: { activity: true, people: true },
    ended: false,
  } as MemberHome;
}

it("八个入口都显示，超过八个才收起第八项及以后，关闭与离线项不占位置", () => {
  const all = Array.from({ length: 11 }, (_, i) => slot("工坊" + i));
  const eight = all.slice(0, 8);
  expect(splitSlots([slot("未开", "closed"), ...eight, slot("未核实", "unavailable")])).toEqual({
    primary: eight,
    rest: [],
  });
  const result = splitSlots(all);
  expect(result.primary).toHaveLength(7);
  expect(result.rest).toEqual(all.slice(7));
  expect([...result.primary, ...result.rest]).toEqual(all);
});

it("同类入口分别打开指定实例，切换与返回清除旧海报、申请和对象标记", () => {
  const first = slot("纸桥"),
    second = slot("手绘"),
    page = home(first, second);
  const old =
    address + "&poster=1&activity=" + first.instance_id + "&target=" + randomUUID() + "#team";
  const next = new URL(panelPath(old, "team", undefined, second.instance_id), address);
  expect(next.search).toBe("?from=invitation&activity=" + second.instance_id);
  expect(titleFor(page, "team", second.instance_id)).toBe("手绘");
  const generic = titleFor(home(), "team");
  expect(panelTitle(page, "team", "?target=" + randomUUID())).toBe(generic);
  expect(panelTitle(page, "team", next.search)).toBe(generic);
  expect(panelTitle(page, "team", next.search + "&poster=1")).toBe("手绘");
  expect(panelTitle(home(second), "team", next.search)).toBe("手绘");
  expect(panelTitle(home(first), "team", next.search)).toBe(generic);
  expect(destination(page, "team", next.search)).toEqual({
    status: "activity",
    kind: "team",
    id: second.instance_id,
    exit: false,
  });
  expect(panelPath(old, null)).toBe("/e/PAPER?from=invitation");
});

it("海报要求唯一、有效且开放的对应实例，不能转到同类入口或本人退出操作", () => {
  const first = slot("纸桥"),
    second = slot("手绘");
  const query = "?poster=1&target=" + randomUUID() + "&activity=" + first.instance_id;
  expect(destination(home(first, second), "team", query)).toMatchObject({
    status: "activity",
    id: first.instance_id,
  });
  for (const status of ["closed", "upcoming", "blocked", "unavailable"] as const)
    expect(destination(home({ ...first, status }, second), "team", query)).toEqual({
      status: "expired",
    });
  expect(destination(home(second), "team", query)).toEqual({ status: "expired" });
  expect(destination(home(first), "board", query)).toEqual({ status: "expired" });
  expect(destination(home(first), "team", query + "&activity=" + second.instance_id)).toEqual({
    status: "expired",
  });
  expect(destination(home(first), "team", query + "&notice=team_result")).toEqual({
    status: "expired",
  });
  expect(destination(home(second), "team", "?activity=" + first.instance_id)).toMatchObject({
    exit: true,
    id: first.instance_id,
  });
});

it("未入队成员有查看权限时可扫团队作品海报，不能借此进入受限的其他板块", () => {
  const team = slot("组队", "blocked");
  const id = randomUUID();
  const board = {
    ...slot("作品", "blocked"),
    kind: "board",
    instance_id: id,
    activity: {
      kind: "board",
      activity_id: id,
      title: "项目看板",
      status: "blocked",
      by_team: true,
      submitted: false,
      actions: ["view"],
    },
  } satisfies MemberHomeSlot;
  const page = home(team, board);
  const query = "?poster=1&target=" + randomUUID() + "&activity=";
  expect(destination(page, "board", query + id)).toEqual({
    status: "activity",
    kind: "board",
    id,
    exit: false,
  });
  expect(destination(page, "team", query + team.instance_id)).toEqual({ status: "expired" });
  board.activity.actions = [];
  expect(destination(page, "board", query + id)).toEqual({ status: "expired" });
});

it("二级清单可打开旧玩法，关闭立即失效，新增组件只显示当前实例", () => {
  const page = home();
  page.secondary = ["icebreaker"];
  expect(moduleFor("icebreaker")?.dialog).toBe(true);
  expect(destination(page, "icebreaker", "")).toMatchObject({ status: "widget" });
  page.secondary = [];
  expect(secondaryEntries(page)).toEqual([]);
  expect(destination(page, "icebreaker", "")).toEqual({ status: "closed" });
  const id = randomUUID();
  page.slots = [{ ...slot("来聊聊"), kind: "icebreaker", instance_id: id, activity: null }];
  expect(destination(page, "icebreaker", "?activity=" + id)).toEqual({
    status: "widget",
    kind: "icebreaker",
    id,
  });
  expect(destination(page, "icebreaker", "?activity=" + randomUUID())).toEqual({
    status: "closed",
  });
});

it("活动开关关闭时不再进入场内画像和找人，独立活动问答及全局我的可用", () => {
  const page = home();
  page.entrances = { profile: false, people: false };
  expect(external(page, "recommend")).toBeNull();
  expect(external(page, "profile")).toBeNull();
  expect(external(page, "ask")).toBe("/find?event=" + page.event_id);
  page.assistants = { activity: false, people: true };
  expect(external(page, "ask")).toBeNull();
  page.entrances.people = true;
  page.recommend.state = "locked";
  expect(external(page, "recommend")).toBe("/me");
});

it("匿名邀请只按公开开关显示锁定标签，关闭来源同时收起相册", () => {
  const tabs = (enabled: boolean) =>
    invitationSections(resolveEventSettings({ plaza: { enabled } }), false);
  expect(tabs(true).map((item) => item.label)).toEqual(["广场", "成员", "活动", "相册"]);
  expect(
    tabs(true)
      .filter((item) => item.locked)
      .map((item) => item.label),
  ).toEqual(["广场", "相册"]);
  expect(tabs(false).map((item) => item.label)).toEqual(["成员", "活动"]);
});

it("即使已结束，下一段回顾的时间仍会触发刷新", () => {
  const page = home();
  page.ended = true;
  page.as_of = "2035-03-20T11:00:00Z";
  page.next_phase_at = "2035-03-20T11:00:04Z";
  page.poster = {
    title: "纸桥",
    starts_at: null,
    ends_at: page.as_of,
    location: "",
    poster_id: null,
  };
  page.schedule = { mode: "recap", previous: null, agenda: [] };
  expect(refreshDelay(page)).toBe(4250);
});

it("公告打开原广场编号，删除或重复编号后拒绝，旧链接不落到第一个同类入口", () => {
  const id = randomUUID(),
    original = originalWidgetId("plaza");
  const row = { ...slot("另一个广场"), kind: "plaza" as const, instance_id: id, activity: null };
  const page = home(row);
  expect(destination(page, "plaza", "")).toEqual({ status: "closed" });
  expect(destination(page, "plaza", "?activity=" + original)).toEqual({ status: "closed" });
  expect(destination(page, "plaza", "?activity=" + id + "&activity=" + original)).toEqual({
    status: "closed",
  });
  const target = {
    kind: "announcement" as const,
    event_id: page.event_id,
    target_id: randomUUID(),
    version: 1,
    instance_id: id,
  };
  const search = new URL(panelPath(address, "plaza", target), address).search;
  expect(destination(page, "plaza", search)).toEqual({ status: "widget", kind: "plaza", id });
  page.slots.push({ ...row, label: "原广场", instance_id: original });
  expect(destination(page, "plaza", "")).toEqual({ status: "widget", kind: "plaza", id: original });
  page.slots.shift();
  expect(destination(page, "plaza", search)).toEqual({ status: "closed" });
});
