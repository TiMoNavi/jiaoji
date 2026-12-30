import { randomUUID } from "node:crypto";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { DiscoveryScreen } from "@jiaoji/feature-discovery/discover";
import type { DiscoveryPerson } from "@jiaoji/schema";
import { CloudAsk } from "../../../packages/features/discovery/src/discover/cloud";

type Page = ComponentProps<typeof DiscoveryScreen>["page"];
type Ready = Extract<Page, { state: "ready" }>;
const event = randomUUID(),
  activity = randomUUID(),
  team = randomUUID();
const person: DiscoveryPerson = {
  id: randomUUID(),
  display_name: "知遥",
  kind: "help",
  recommendation_id: randomUUID(),
  reason: "对方写道「录过纸桥承重过程」，你可以就这件事向对方请教。",
};
function render(page: Page) {
  return renderToStaticMarkup(<DiscoveryScreen page={page} refresh={vi.fn()} select={vi.fn()} />);
}
function entry(): Ready {
  const home = {
    event_id: event,
    current_phase: "together",
    phase_version: 3,
    ended: false,
    as_of: "2031-09-16T02:20:00Z",
    phases: [{ id: "together", label: "破冰" }],
    poster: { title: "纸桥漫游会" },
    profile: { state: "published" },
    recommend: { state: "available", via: "discover", goal: "找一位纸艺同好" },
    assistants: { people: true, activity: false },
    slots: [{ kind: "team", status: "available" }],
  } as Ready["home"];
  return {
    state: "ready",
    home,
    route: { event, via: "discover" },
    back: "/e/BRG678",
    needs: { default_visibility: "members", items: [], writable: true },
    feed: {
      phase_id: "together",
      phase_version: 3,
      event_id: event,
      ended: false,
      paused: false,
      items: [{ kind: "person", person }],
    },
  };
}

it("草稿只能跳到制作页和普通活动，保留本场、队伍及招募缺口", () => {
  const page = entry();
  const body = render({
    ...page,
    state: "locked",
    home: { ...page.home, profile: { ...page.home.profile, state: "draft" } },
    route: { event, via: "team", activity, team, gap: 0 },
  });
  expect(body).toContain("继续做画像");
  expect(body).toContain(
    "/chat?from=find&amp;event=" +
      event +
      "&amp;via=team&amp;activity=" +
      activity +
      "&amp;team=" +
      team +
      "&amp;gap=0",
  );
  expect(body).toContain("/e/BRG678");
  expect(body).not.toContain(person.display_name);
  expect(body).not.toContain("换一批");
});
it("本场收起画像入口时引导未发布者去全局我的", () => {
  const page = entry();
  page.home.entrances = { profile: false, people: true };
  page.home.profile.state = "unavailable";
  page.home.recommend.state = "locked";
  const html = render({ ...page, state: "locked" });
  expect(html).toContain('href="/me"');
  expect(html).not.toContain("/chat");
});
it("首屏只挂一张卡，整卡和默认竖幅插画在同一个画像按钮里，单向不猜对方需要", () => {
  const page = entry();
  const next = {
    ...person,
    id: randomUUID(),
    recommendation_id: randomUUID(),
    display_name: "下一位的名字",
  };
  page.feed.items.push({ kind: "person", person: next });
  const body = render(page);
  expect(body).not.toContain(next.display_name);
  const summaries = [...body.matchAll(/<button class="jd-summary"[^>]*>([\s\S]*?)<\/button>/g)];
  expect(summaries).toHaveLength(1);
  const summary = summaries[0]?.[1] ?? "";
  for (const text of [
    'src="/avatars/default-rect.png"',
    "完整画像",
    person.display_name,
    "能帮你什么",
    person.reason,
  ])
    expect(summary).toContain(text);
  expect(summary).not.toContain("联系方式");
  for (const text of ["你们互补在哪", "只用于推荐", "对方的需要"]) expect(body).not.toContain(text);
  for (const text of [
    "想认识",
    "撤回上一张",
    "先跳过",
    "搜索想找的人",
    "筛选、设置和想认识我的人",
    "右滑写申请，点“发送申请”才发出。左滑跳过，TA 不会知道。",
  ])
    expect(body).toContain(text);
  expect(body).not.toContain("确认发送");
});
it("首次刷卡的云朵提示说明同意后只展示好友可见的联系方式", () => {
  const body = renderToStaticMarkup(
    <CloudAsk
      event={event}
      person={person}
      coach
      onWant={vi.fn()}
      onNote={vi.fn()}
      onPlanet={vi.fn()}
      onDismiss={vi.fn()}
    />,
  );
  expect(body).toContain("TA 同意后，你们能看到彼此愿意给好友看的联系方式。");
  expect(body).toContain("开始看");
});
it("共同兴趣和互补严格使用服务端标签，关闭对话后不显示入口", () => {
  const page = entry();
  page.home.assistants = null;
  for (const kind of ["mutual", "interest"] as const) {
    page.feed.items = [{ kind: "person", person: { ...person, kind } }];
    const body = render(page);
    expect(body).toContain(kind === "interest" ? "你们的共同兴趣" : "你们互补在哪");
    expect(body).not.toContain("搜索想找的人");
  }
});
it("活动已结束只能回看，隐藏反馈、换方向、发起介绍和找人入口", () => {
  const page = entry();
  page.feed.ended = page.home.ended = true;
  page.feed.items = [
    {
      kind: "person",
      person: { ...person, kind: "review", reason: "你在这场活动里看过这位成员。" },
    },
  ];
  const body = render(page);
  expect(body).toContain("本场回顾");
  expect(body).toContain("完整画像");
  for (const text of ["想认识", "已认识", "换个方向", "对话找人", "队伍找人", "换一批"])
    expect(body).not.toContain(text);
});
it("定位到本场可见队伍，关闭该板块后不显示入口和招募原文", () => {
  const page = entry();
  page.feed.items = [
    {
      kind: "team",
      activity_id: activity,
      target_id: team,
      title: "蓝图队",
      recruiting: "缺一位掌镜人",
      actions: ["view"],
      gaps: [],
      remaining: 1,
    },
  ];
  expect(render(page)).toContain(
    "/e/BRG678?activity=" + activity + "&amp;target=" + team + "#team",
  );
  page.home.slots[0]!.status = "closed";
  const body = render(page);
  expect(body).not.toContain("蓝图队");
  expect(body).not.toContain("掌镜人");
  expect(body).not.toContain("#team");
  const slot = page.home.slots[0]!;
  slot.instance_id = activity;
  page.home.slots.unshift({ ...slot, status: "available", instance_id: randomUUID() });
  expect(render(page)).not.toContain("掌镜人");
  slot.status = "available";
  expect(render(page)).toContain(`/e/BRG678?activity=${activity}&amp;target=${team}#team`);
});
it("从第二个组队入口定向找人，空结果和页底都能返回原实例与队伍", () => {
  const page = entry();
  const slot = page.home.slots[0]!;
  page.home.slots = [
    { ...slot, instance_id: randomUUID() },
    { ...slot, instance_id: activity },
  ];
  page.team = { activity, team, name: "纸桥", gaps: ["摄影"], remaining: 1 };
  page.route = { event, via: "team", activity, team, gap: 0 };
  page.feed.items = [];
  const href = `/e/BRG678?activity=${activity}&amp;target=${team}#team`;
  expect(render(page).split(href)).toHaveLength(3);
  expect(render({ state: "error", route: page.route, back: page.back, error: "请重试" })).toContain(
    href,
  );
});
it("活动未开始、无人可推荐、部分设置不可用时仍可返回", () => {
  const page = entry();
  page.feed.paused = true;
  page.home.poster.starts_at = "2031-09-17T02:20:00Z";
  page.feed.items = [];
  const body = render(page);
  for (const text of ["活动开始前", "暂时没有合适的推荐", "暂时无法核对", "/e/BRG678"])
    expect(body).toContain(text);
});
it("加载、身份失效与登录回跳均不泄露旧结果", () => {
  const loading = render({ state: "loading" });
  expect(loading).toContain("正在核对");
  const failed = render({
    state: "error",
    error: "请登录",
    route: { event, via: "discover", direction: "interest" },
    login: true,
  });
  expect(failed).toContain("重新登录");
  expect(failed).toContain(
    encodeURIComponent("/discover?event=" + event + "&via=discover&direction=interest"),
  );
  for (const body of [loading, failed]) expect(body).not.toContain(person.display_name);
});
