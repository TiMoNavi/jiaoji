import { createRequire } from "node:module";
import { createElement } from "react";
import type * as ReactServer from "react-dom/server";
import { expect, it, vi } from "vitest";
import { rosterFor } from "../src/manage/desk";
import type { Checkin, Schedule, Tasks } from "../src/activity-types";
import { deskAccess, deskFor, gatesFor, schedulesFor, sessionGateKind } from "../src/manage/model";
import { deskPeople } from "../src/manage/routes";
import { Projection, projectsAttendance } from "../src/modules/checkin/projection";
import { scanReceipt } from "../src/modules/checkin/receipt";
import { sessionInfo } from "../src/modules/checkin/settings";

const at = "2031-03-16T01:00:00Z";
const zone = "Asia/Shanghai";
const live = { now: Date.parse(at), zone, draft: false, ended: false };
const base = { open: true, title: "展厅", version: 1, links: {} };
const gate: Checkin = {
  ...base,
  kind: "checkin",
  id: "east",
  links: { sessions: "agenda" },
  config: { item_id: "talk" },
  data: {
    session_label: "东厅 · 展示",
    checked_in_at: at,
    present: [
      { user_id: "one", at, by: "scan", checkin_ref: "AAA1-BBB2" },
      { user_id: "two", at, by: "organizer", historical: true },
    ],
  },
};
const tasks: Tasks = {
  ...base,
  kind: "tasks",
  id: "walk",
  config: {
    closes_at: null,
    tasks: [{ id: "first", title: "摄影", description: "", verify: "code" }],
  },
  data: {
    done: {},
    codes: { first: "M0CK" },
    progress: [{ user_id: "two", name: "同名", done: ["first"] }],
  },
};
const schedule: Schedule = {
  ...base,
  kind: "schedule",
  id: "agenda",
  config: {
    items: [
      {
        id: "talk",
        title: "展示",
        track: "东厅",
        speaker: "",
        location: "",
        description: "",
        starts_at: at,
        ends_at: null,
      },
    ],
  },
  data: { favorites: [] },
};

it("开放的工作人员入口分别取确认对象、记录和参数，未登记者不能进入", () => {
  const source = deskFor(gate.kind)!;
  const desk = source.read(gate);
  expect(source.action).toBe("mark");
  expect(source.includeSelf).toBe(true);
  expect(desk.records("", zone, false)).toEqual(new Map([["one", "03-16 09:00 · 扫码签到"]]));
  expect(desk.records("", zone, true).get("two")).toBe("历史签到，入场待核实");
  expect(desk.mark("one", false, "skip", desk.references?.get("one"))).toEqual({
    user_id: "one",
    present: false,
    checkin_ref: "AAA1-BBB2",
  });
  expect(deskFor(schedule.kind)).toBeUndefined();
  expect(deskAccess(schedule, live, true)).toBe("blocked");
  expect(
    deskPeople(
      { items: [{ user_id: "one", display_name: "雪" }] },
      schedule.kind,
      new Map(),
      "all",
    ),
  ).toEqual([]);
});

it("口令和记录仅指向所选任务，确认参数不含签到核对号", () => {
  const source = deskFor(tasks.kind)!;
  const desk = source.read(tasks);
  expect(source.includeSelf).toBe(false);
  expect(desk.options).toEqual(tasks.config.tasks);
  expect(desk.codes?.first).toBe("M0CK");
  expect(desk.records("other", zone, false).size).toBe(0);
  expect(desk.records("first", zone, false).get("two")).toBe("已完成");
  expect(desk.mark("two", true, "first", "ignore")).toEqual({
    user_id: "two",
    task_id: "first",
    done: true,
  });
  const later = { ...tasks, config: { ...tasks.config, opens_at: "2032-03-16T01:00:00Z" } };
  expect(deskAccess(later, live, true)).toBe("corrections");
  expect(deskAccess(later, live, false)).toBe("blocked");
});

it("同名日程按连接编号投影，原来源关闭或缺失不替换，打卡台不能显示签到码", () => {
  const other = { ...schedule, id: "second" };
  const closed = { ...schedule, open: false };
  const items = [other, tasks, closed, gate];
  expect(gatesFor(items)).toEqual([gate]);
  expect(sessionGateKind()).toBe(gate.kind);
  expect(schedulesFor(items)).toEqual([other, closed]);
  expect(sessionInfo(gate, schedulesFor(items)).reason).toContain("已关闭");
  expect(sessionInfo(gate, [other]).reason).toContain("请先在日程添加环节");
  expect(sessionInfo(gate, [other, schedule])).toEqual({ label: "东厅 · 展示", reason: "" });
  expect(projectsAttendance(gate)).toBe(true);
  expect(projectsAttendance(tasks)).toBe(false);
  expect(projectsAttendance(schedule)).toBe(false);
  expect(projectsAttendance(undefined)).toBe(false);
});

it("签到结果只认本次扫码对应的实例和有效记录", () => {
  expect(scanReceipt(gate, gate.id)).toMatchObject({ done: true, title: "展厅 · 东厅 · 展示" });
  expect(scanReceipt(gate, "other").done).toBe(false);
  expect(scanReceipt({ ...gate, data: { ...gate.data, historical: true } }, gate.id).done).toBe(
    false,
  );
  expect(scanReceipt(tasks, tasks.id).done).toBe(false);
});

// 用当前 Next 安装的同一版 React 渲染真实投屏，避免让测试依赖工作区顶层的提升方式。
const next = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const { renderToStaticMarkup } = next("react-dom/server") as typeof ReactServer;

it("投屏在来源关闭、失效或移除时清空全部场次内容，管理者仍能在配置中核对", () => {
  const session = { ...schedule.config.items[0]!, location: "四楼" };
  const source = { ...schedule, config: { items: [session] } };
  const closed = { ...source, open: false };
  const other = { ...source, id: "elsewhere" };
  const project = (items: Schedule[]) =>
    renderToStaticMarkup(
      createElement(Projection, {
        eventId: "today",
        title: "测试活动",
        activity: { ...gate, title: "东厅 · 展示签到" },
        items,
      }),
    );
  const active = project([source]);
  expect(active).toContain("东厅 · 展示 · 四楼");
  expect(active).toContain("正在更新签到码");
  expect(sessionInfo(gate, [closed], zone).label).toContain("东厅 · 展示 · 四楼");
  for (const sources of [[other, closed], [other], [], [{ ...source, config: { items: [] } }]]) {
    const html = project(sources);
    expect(html).toContain("签到投影已暂停");
    expect(html).not.toMatch(/东厅|展示|四楼|测试活动|人已签到|正在更新签到码|签到二维码/);
  }
  expect(project([source])).toBe(active);
});

it("改期纠错按本人的真实编号排除本人打卡，同名他人仍可撤销，身份不明时不显示名单", async () => {
  const self = "b2343456-3caa-4781-8910-000000000010";
  const other = "b2343456-3caa-4781-8910-000000000020";
  const items = [self, other].map((user_id) => ({
    user_id,
    role: "member",
    state: "active",
    display_name: "姚星",
  }));
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ items }))
    .mockResolvedValueOnce(Response.json({ id: self.toUpperCase() }))
    .mockResolvedValueOnce(Response.json({ items }))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ items }));
  vi.stubGlobal("fetch", fetcher);
  try {
    const records = new Map([
      [self, "已完成"],
      [other, "已完成"],
    ]);
    const list = await rosterFor("spring", tasks.id, true, false);
    expect(deskPeople(list, tasks.kind, records, "confirmed").map((p) => p.user_id)).toEqual([
      other,
    ]);
    await expect(rosterFor("spring", tasks.id, true, false)).rejects.toThrow("本人身份");
    const attendance = await rosterFor("spring", gate.id, true, true);
    expect(deskPeople(attendance, gate.kind, records, "confirmed")).toHaveLength(2);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      "/api/events/spring/members",
      "/api/account/me",
      "/api/events/spring/members",
      "/api/account/me",
      "/api/events/spring/members",
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});
