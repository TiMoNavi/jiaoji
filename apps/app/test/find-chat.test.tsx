import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import {
  CurrentDirection,
  availability,
  entryOptions,
  profilePath,
  assistantPurpose,
  type Home,
} from "../app/(product)/find/direction";

const id = randomUUID();
const asOf = "2026-12-14T01:00:00Z";
const home: Home = {
  event_id: id,
  as_of: asOf,
  ended: false,
  current_phase: "meeting",
  phase_gap: false,
  phases: [
    { id: "meeting", label: "交流", goal: "认识做过相似项目的人" },
    { id: "next", label: "展示", goal: "找作品作者" },
  ],
  recommend: {
    title: "帮我找人",
    goal: "认识做过相似项目的人",
    state: "available",
    via: "talk",
    action: "talk",
    return_to: null,
  },
  slots: [],
};
const team = {
  activity_id: randomUUID(),
  kind: "team" as const,
  title: "纸桥",
  status: "completed" as const,
  actions: [],
  joined: true,
  can_find_teammates: true,
  remaining: 1,
};
function view(changes: Partial<Home> = {}) {
  return renderToStaticMarkup(<CurrentDirection home={{ ...home, ...changes }} eventId={id} />);
}
function withTeam(change: Partial<typeof team> & { closes_at?: string } = {}) {
  return view({
    slots: [
      {
        kind: "team",
        label: "组队",
        detail: "",
        focus: false,
        status: "completed",
        activity: { ...team, ...change },
      },
    ],
  });
}

it("活动问答与找人沿用原场，制作入口只持有允许的回跳参数", () => {
  const query = new URLSearchParams({ event: id, mode: "activity", via: "team", next: "other" });
  expect(entryOptions(query)).toEqual({ expected: id });
  expect(entryOptions(query)).toEqual(entryOptions(new URLSearchParams({ event: id })));
  expect(profilePath(id)).toEqual("/chat?from=find&event=" + id + "&via=talk");
  query.append("event", randomUUID());
  expect(entryOptions(query).expected).toBe("");
});
it("当前时段只展示该阶段的目标，空档不填充其他时段", () => {
  expect(view()).toContain("交流");
  expect(view()).toContain("认识做过相似项目的人");
  expect(view()).not.toContain("找作品作者");
  expect(view()).toContain("via=discover");
  expect(view({ phase_gap: true })).not.toContain("认识做过相似项目的人");
  expect(view({ current_phase: null })).not.toContain("交流");
});
it("仅本人在仍开放、有余位、有招募资格的队里才展示队伍找人", () => {
  expect(withTeam()).toContain("via=team");
  for (const changes of [
    { joined: false },
    { remaining: 0 },
    { can_find_teammates: false },
    { closes_at: asOf },
  ]) {
    expect(withTeam(changes)).not.toContain("via=team");
  }
});
it("换场、画像失效、活动结束时不留新的找人入口", () => {
  for (const html of [
    view({ event_id: randomUUID() }),
    view({ ended: true }),
    view({ recommend: { ...home.recommend, state: "locked", action: "start" } }),
  ]) {
    expect(html).not.toContain("via=");
    expect(html).not.toContain("认识做过相似项目的人");
  }
});

const published = {
  ...home,
  profile: {
    title: "我的画像" as const,
    state: "published" as const,
    label: "查看",
    action: "page" as const,
  },
  assistants: { people: true, activity: true },
};
it("只锁推荐，活动问答不依赖画像，关闭任一入口后独立判断", () => {
  const locked = {
    ...published,
    profile: { ...published.profile, state: "draft" as const },
    recommend: { ...published.recommend, state: "locked" as const },
    assistants: { people: false, activity: true, people_enabled: true },
  };
  expect(availability(locked, "activity")).toBe("open");
  expect(availability(locked, "people")).toBe("locked");
  expect(assistantPurpose(locked)).toBe("activity");
  expect(assistantPurpose(published)).toBe("people");
  const peopleOnly = { ...published, assistants: { people: true, activity: false } };
  expect(availability(peopleOnly, "activity")).toBe("closed");
  expect(availability(peopleOnly, "people")).toBe("open");
  expect(
    availability({ ...published, assistants: { people: false, activity: true } }, "people"),
  ).toBe("closed");
  expect(availability({ ...published, assistants: null }, "people")).toBe("unknown");
  expect(availability(null, "people")).toBe("unknown");
  expect(availability(undefined, "people")).toBe("checking");
});
it("活动后只回顾仍可访问的往来，已撤回或未发布不展示旧记录", () => {
  expect(availability({ ...published, ended: true }, "people")).toBe("recommendations");
  expect(availability(published, "people", true)).toBe("recommendations");
  expect(availability({ ...published, ended: true, assistants: null }, "activity")).toBe("history");
  expect(
    availability(
      { ...published, ended: true, profile: { ...published.profile, state: "draft" } },
      "people",
    ),
  ).toBe("closed");
});

it.each(["empty", "draft"] as const)(
  "未发布、快填和撤回显示制作入口，主办方关闭时不提示发布即可找人 (%s)",
  (state) => {
    const locked = {
      ...published,
      profile: { ...published.profile, state },
      recommend: { ...published.recommend, state: "locked" as const, via: "discover" as const },
    };
    const flags = { people: false, activity: true };
    const check = (people_enabled: boolean) =>
      availability({ ...locked, assistants: { ...flags, people_enabled } }, "people");
    expect(check(true)).toBe("locked");
    expect(check(false)).toBe("closed");
    expect(availability({ ...locked, assistants: flags }, "people")).toBe("locked");
    expect(availability({ ...locked, assistants: null }, "people")).toBe("unknown");
    expect(availability({ ...locked, assistants: flags, ended: true }, "people")).toBe("closed");
    expect(availability({ ...locked, assistants: flags }, "activity")).toBe("open");
  },
);

it("无权、资料暂不可用、已发布但找人关闭均不能当作未发布", () => {
  const assistants = { people: false, activity: true, people_enabled: true };
  expect(availability({ ...published, assistants }, "people")).toBe("closed");
  const profile = { ...published.profile, state: "unavailable" as const };
  const recommend = { ...published.recommend, state: "unavailable" as const };
  expect(availability({ ...published, profile, recommend, assistants }, "people")).toBe("unknown");
  expect(availability({ ...published, assistants: null }, "people")).toBe("unknown");
});
