import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  EMPTY_EVENT_INFO,
  OwnedEvent,
  resolveEventSettings,
  type MemberHome,
  type MemberHomeSlot,
} from "@jiaoji/schema";
import { Features, Tabs, Tools } from "../../../packages/features/event/src/member/ports";
import { Guide } from "../../../packages/features/event/src/member/guide";
import { Entries } from "../../../packages/features/event/src/manage/entries";
import { availability, canFindForTeam, nextCheck } from "../app/(product)/find/direction";

function entry(index: number): MemberHomeSlot {
  const id = randomUUID();
  const label = "制作区" + (index + 1);
  return {
    kind: "team",
    label,
    focus: index === 9,
    status: "available",
    detail: "找搭档",
    instance_id: id,
    activity: {
      kind: "team",
      activity_id: id,
      status: "available",
      title: label,
      actions: ["view"],
    },
  };
}

function page(count = 1): MemberHome {
  return {
    event_id: randomUUID(),
    as_of: "2037-03-12T01:00:00.000Z",
    template_id: null,
    time_zone: "Asia/Shanghai",
    track: null,
    ended: false,
    phases: [{ id: "makers", label: "制作", goal: "一起做纸桥" }],
    current_phase: "makers",
    phase_version: 1,
    phase_gap: false,
    next_phase_at: null,
    poster: { title: "纸桥", starts_at: null, ends_at: null, location: "", poster_id: null },
    main: {
      headline: "试试造一座纸桥",
      skippable: true,
      remaining_seconds: null,
      steps: [],
      button: { target: "info", label: "活动说明" },
    },
    profile: { title: "我的画像", label: "查看画像", state: "published", action: "page" },
    recommend: {
      title: "帮我找人",
      via: "discover",
      goal: "找伙伴",
      state: "available",
      action: "discover",
      return_to: null,
    },
    assistants: { people: true, activity: false },
    slots: Array.from({ length: count }, (_, i) => entry(i)),
    plaza: { can_post: false, album: false },
    announcement: "",
    notifications: null,
    schedule: { mode: "empty", message: "暂无安排" },
    issues: [],
  };
}

it("画像入口关闭时只允许已经核实可用的找人，不把未知状态当作已授权", () => {
  const home = page();
  home.entrances = { profile: false, people: true };
  home.profile.state = "unavailable";
  expect(availability(home, "people")).toBe("open");
  expect(availability(home, "people", true)).toBe("recommendations");
  home.recommend.state = "history";
  expect(availability(home, "people", true)).toBe("recommendations");
  home.entrances.profile = true;
  expect(availability(home, "people", true)).toBe("closed");
  home.entrances.profile = false;
  home.recommend.state = "locked";
  expect(availability(home, "people")).toBe("closed");
  expect(availability(home, "people", true)).toBe("closed");
  home.recommend.state = "unavailable";
  expect(availability(home, "people")).toBe("unknown");
  home.entrances.people = false;
  home.recommend.state = "available";
  expect(availability(home, "people")).toBe("closed");
  expect(availability(home, "people", true)).toBe("closed");
});

it("八项全显，九项开始只展开前七个且更多入口准确计数和提示重点", () => {
  const tools = (count: number) =>
    renderToStaticMarkup(<Tools home={page(count)} open={vi.fn()} />);
  expect(tools(8)).toContain("制作区8");
  expect(tools(8)).not.toContain("更多");
  const html = tools(10);
  expect(html.match(/data-kind=/g)).toHaveLength(7);
  expect(html).toContain("制作区7");
  expect(html).not.toContain("制作区8");
  expect(html).toMatch(/mh-slot mh-hot.*更多.*还有 3 个/);
});

it("两个开关分开生效，关闭画像后‘我的’仍到全局页，关闭找人仍可问活动", () => {
  const home = page();
  const open = vi.fn();
  function render() {
    return renderToStaticMarkup(
      <>
        <Features home={home} open={open} />
        <Tabs home={home} open={open} onHome back={vi.fn()} />
      </>,
    );
  }
  expect(render()).toMatch(/我的画像.*活动助手.*找人/);
  home.entrances = { profile: false, people: false };
  const hidden = render();
  expect(hidden).not.toMatch(/我的画像|活动助手|找人|去做画像/);
  expect(hidden).toContain('href="/me"');
  home.assistants = { activity: true, people: true };
  expect(render()).toMatch(/活动助手.*问活动/);
  expect(render()).not.toContain("找人");
  home.entrances.profile = true;
  expect(render()).toContain("我的画像");
  expect(render()).toContain("/me?event=" + home.event_id);
});

it("单个阶段可无小步骤，十二个阶段和五项引导按实际数量渲染", () => {
  const home = page();
  const render = () => renderToStaticMarkup(<Guide home={home} open={vi.fn()} />);
  expect(render()).not.toMatch(/mh-steps|mh-phases/);
  home.phases = Array.from({ length: 12 }, (_, i) => ({
    id: "part" + i,
    label: "第" + (i + 1) + "轮",
    goal: "手工",
  }));
  home.current_phase = "part11";
  home.main.steps = Array.from({ length: 5 }, (_, i) => ({
    target: "info",
    label: "小步" + i,
    progress: "suggested",
  }));
  expect(render()).toContain("第12轮");
  expect(render()).toContain('aria-current="step"');
  expect(render().match(/小步/g)).toHaveLength(5);
});

it("主办方核对当前状态，关闭项也保留排序操作；重号时给出原因", () => {
  const event = OwnedEvent.parse({
    id: randomUUID(),
    status: "published",
    kind: "casual",
    audience: "",
    join_policy: "open",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    announcement: "",
    settings: resolveEventSettings({ entrances: { people: false } }),
    code: null,
    info: EMPTY_EVENT_INFO,
    member_count: 1,
    pending_count: 0,
    is_owner: true,
  });
  const id = randomUUID();
  const activities = [{ id, kind: "checkin" as const, title: "北门", open: false }];
  const render = () =>
    renderToStaticMarkup(<Entries event={event} activities={activities} onChange={vi.fn()} />);
  expect(render()).toMatch(/我的画像.*帮我找人.*入口顺序.*北门.*未开放/);
  expect(render()).toContain("下移第 1 个入口，北门");
  event.settings.entrances!.widgets = [{ kind: "icebreaker", id, title: "破冰", open: false }];
  expect(render()).toContain("编号重复");
  expect(render()).not.toContain("下移");
});

it("错过第一组招募时仍可使用本人的第二组，按最早截止时间复核", () => {
  const home = page(2);
  const later = home.slots[1]!.activity!;
  if (later.kind !== "team") throw new Error("样例不是组队");
  Object.assign(later, {
    joined: true,
    can_find_teammates: true,
    remaining: 1,
    closes_at: "2037-03-12T01:00:05Z",
  });
  expect(canFindForTeam(home)).toBe(true);
  expect(nextCheck(home)).toBe(5000);
  home.entrances = { people: false };
  expect(canFindForTeam(home)).toBe(false);
});
