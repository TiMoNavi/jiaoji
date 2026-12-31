import { blockDefinition, type ActivityView } from "@jiaoji/schema";
import { afterEach, expect, it, vi } from "vitest";
import type { Schedule, Team } from "../src/activity-types";
import { ModuleList } from "../src/manage/module-list";
import { ActivityPanel, toggleActivity } from "../src/manage/panel";
import { selectedModule } from "../src/manage/selection";
import { base, member, render } from "./outcome-samples";

const agenda: Schedule = {
  ...base,
  kind: "schedule",
  config: { items: [] },
  data: { favorites: [] },
};
const group: Team = {
  ...base,
  kind: "team",
  title: "组队",
  id: "groups",
  config: { max_size: 4, closes_at: null },
  data: { teams: [], my_team_id: null, applied: [] },
};
const other: Team = { ...group, id: "second", version: 7, open: false };
const notes = {
  ...base,
  id: "notes",
  kind: "field_notes",
  title: "手记",
  config: {},
  data: {},
} as const;
const items: ActivityView[] = [agenda, group, other, notes];
const issue = { activity_id: agenda.id, message: "请添加至少一个日程环节，或先关闭日程。" };
const props = {
  eventId: member.eventId,
  items,
  clock: { now: 100, zone: member.timeZone, draft: false, ended: false },
  busy: false,
  issues: [issue],
  select: vi.fn(),
  create: vi.fn(),
  run: vi.fn(),
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("现场和旧列表入口都不代选，指定同名板块时只打开原实例，返回列表时没有编辑项", () => {
  for (const hash of ["", "#event-timeline", "#event-activities"]) {
    expect(selectedModule(items, hash)).toEqual({ current: undefined, missingAnchor: undefined });
  }
  const hash = "#event-activity-second";
  expect(selectedModule(null, hash)).toEqual({ current: undefined, missingAnchor: undefined });
  const selection = selectedModule(items, hash);
  expect(selection.current).toBe(other);
  expect(selection.missingAnchor).toBeUndefined();
  const html = render(<ModuleList {...props} {...selection} />);
  expect(html).toMatch(/aria-pressed="true"[^<]*<svg.*?<strong>组队 · 2<\/strong>/);
  expect(html).not.toContain("组队 · 2启用");
  const panel = render(<ActivityPanel {...props} activity={other} problems={[]} />);
  expect(panel).toContain('id="event-activity-second"');
  expect(panel).toContain("返回板块列表");
  expect(panel).toContain("重新开放");
  expect(panel).toContain("重命名或删除板块");
});

it("目标不存在或刚被删掉时，提示过期，不跳到待填的日程或同名板块", () => {
  const remaining = [agenda, group];
  for (const hash of ["#event-activity-second", "#event-activity-", "#event-activity-unknown"]) {
    const selection = selectedModule(remaining, hash);
    expect(selection).toEqual({ current: undefined, missingAnchor: hash.slice(1) });
    const html = render(<ModuleList {...props} items={remaining} {...selection} />);
    expect(html).toContain("找不到链接里的板块");
    expect(html).toContain('id="' + hash.slice(1) + '" role="alert"');
    expect(html).not.toContain('aria-pressed="true"');
    expect(html).toContain("去填");
    expect(html).toContain("组队启用");
  }
});

it("待填的显示原因，已配置的按实例开关，仅供主办方的工具单列", () => {
  const html = render(<ModuleList {...props} />);
  expect(html).toContain("参加者能用的");
  expect(html).toContain(blockDefinition(agenda.kind).icon);
  expect(html).toContain("请添加至少一个日程环节");
  expect(html).not.toContain(agenda.title + "启用");
  expect(html).toContain('aria-label="组队 · 1启用" aria-checked="true"');
  expect(html).toContain('aria-label="组队 · 2启用" aria-checked="false"');
  expect(html.split("仅主办方可用")[0]).not.toContain("手记");
  expect(html).toContain('aria-label="手记启用"');
  expect(html.match(/role="switch"/g)).toHaveLength(3);
  expect(props.run).not.toHaveBeenCalled();
  expect(props.select).not.toHaveBeenCalled();
});

it("关联的组队已关闭时提示如何检查连接，不断定下游作品已隐藏", () => {
  const board: ActivityView = {
    ...base,
    id: "board",
    kind: "board",
    title: "作品",
    links: { teams: other.id },
    config: { closes_at: null },
    data: { by_team: true, entries: [] },
  };
  const attention = {
    activity_id: board.id,
    message: "请重新打开组队或更换连接，或先关闭项目看板。",
  };
  const html = render(<ModuleList {...props} items={[other, board]} issues={[attention]} />);
  expect(html).toContain("请重新打开组队或更换连接");
  expect(html).not.toMatch(/参加者.*看不到|作品已隐藏/);
});

it("列表开关与设置共用写入流程，路径、配置版本和状态只取所选实例", async () => {
  const fetcher = vi.fn(async () => Response.json({}));
  vi.stubGlobal("fetch", fetcher);
  const run = vi.fn(async (task: () => Promise<unknown>) => {
    await task();
    return true;
  });
  for (const activity of [other, group]) {
    await toggleActivity({ ...props, activity, run });
    expect(fetcher).toHaveBeenLastCalledWith(
      "/api/events/venue/activities/" + activity.id,
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ version: activity.version, open: !activity.open }),
      }),
    );
  }
  expect(run).toHaveBeenCalledTimes(2);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
