import { type EventTemplateId, DiscoveryActivityCard, type ActivityCard } from "@jiaoji/schema";
import { expect, it } from "vitest";
import { planDiscovery, type DiscoveryItem } from "../src/layout";
import { cards, event, people, selection } from "./fixtures/discovery-layout";

const welcome = [7, 1, 0, 2],
  team = [4, 5, 0, 1],
  workshop = [5, 1, 2, 2],
  showcase = [4, 0, 5, 1],
  review = [7, 0, 3, 0];
const schedule = {
  hackathon: { signup: welcome, team, build: workshop, demo: showcase, after: review },
  academic: { pre: welcome, checkin: welcome, session: workshop, break: welcome, after: review },
  academy: { pre: welcome, checkin: welcome, during: workshop, wrap: showcase, after: review },
  forum: { pre: welcome, talk: workshop, panel: workshop, expo: showcase, after: review },
  casual: { checkin: welcome, icebreak: welcome, group: workshop, free: welcome, after: review },
  custom: { pre: welcome, checkin: welcome, during: workshop, wrap: showcase, after: review },
} satisfies Partial<Record<EventTemplateId, Record<string, number[]>>>;
const cases = (Object.keys(schedule) as (keyof typeof schedule)[]).flatMap((template) =>
  Object.entries(schedule[template]).map(([phase, expected]) => ({ template, phase, expected })),
);

function mix<T>(items: DiscoveryItem<T>[]) {
  return [
    items.filter((item) => item.kind === "person").length,
    items.filter((item) => item.kind === "team").length,
    items.filter((item) => item.kind === "project").length,
    items.filter((item) => item.kind === "session" || item.kind === "task").length,
  ];
}

it.each(cases)(
  "$template / $phase 采用约定比例，先算曝光人数再插入合格人物",
  ({ template, phase, expected }) => {
    const batch = planDiscovery(event(template, phase), selection());
    expect(batch.people).toBe(expected[0]);
    const page = batch.fill(people(10));
    expect(mix(page)).toEqual(expected);
    expect(page[0]?.kind).toBe(
      expected[1] === 5 ? "team" : expected[2] === 5 ? "project" : "person",
    );
    if (expected[3] === 2) {
      expect(page.some((item) => item.kind === "session")).toBe(true);
      expect(page.some((item) => item.kind === "task")).toBe(true);
    }
  },
);

it("关闭组队后五个空位先补人物，曝光不足才把其余板块带入", () => {
  const open = [...cards("session", 2), ...cards("project", 6)];
  const batch = planDiscovery(event("hackathon", "team"), open);
  expect(batch.people).toBe(9);
  expect(mix(batch.fill(people(10)))).toEqual([9, 0, 0, 1]);
  expect(mix(batch.fill(people(2)))).toEqual([2, 0, 6, 2]);
  expect(mix(batch.fill([]))).toEqual([0, 0, 6, 2]);
});

it("所有板块都关闭或有资格的候选不足时不造卡，也不额外领取人物", () => {
  const batch = planDiscovery(event("custom", "during"), []);
  expect(batch.people).toBe(10);
  expect(batch.fill([])).toEqual([]);
  const accepted = people(3);
  expect(batch.fill(accepted)).toEqual(accepted.map((person) => ({ kind: "person", person })));
  expect(planDiscovery(event("academic", "break"), cards("session", 1)).fill([])).toHaveLength(1);
});

it("人物和来源只展示一次，重复的版本不能抢额外位置，不改变人物的顺序", () => {
  const one = cards("team", 1)[0]!;
  const duplicate = { ...one, target_id: one.target_id.toUpperCase(), source_version: "另一版本" };
  const input = [one, duplicate, ...cards("session", 1)] satisfies ActivityCard[];
  const [a, b] = people(2);
  const accepted = [a!, { ...a!, id: a!.id.toUpperCase() }, b!];
  const plan = planDiscovery(event("hackathon", "team"), input);
  expect(plan.people).toBe(8);
  const page = plan.fill(accepted);
  expect(mix(page)).toEqual([2, 1, 0, 1]);
  expect(page.flatMap((card) => (card.kind === "person" ? [card.person.rank] : []))).toEqual([
    0, 1,
  ]);
  expect(plan.fill(accepted)).toEqual(page);
});

it("回顾只用传入的可复看项目和历史人物，不提供已过期缺口或内部编号", () => {
  const all = selection();
  const before = structuredClone(all);
  const batch = planDiscovery(event("forum", "after"), all);
  const items = batch.fill(people(1));
  expect(mix(items)).toEqual([1, 0, 9, 0]);
  for (const item of items) {
    if (item.kind === "person") continue;
    expect(item).toMatchObject({ kind: "project", actions: ["view"], gaps: [] });
    expect(item).not.toHaveProperty("source_version");
    expect(item).not.toHaveProperty("author_id");
    expect(DiscoveryActivityCard.safeParse(item).success).toBe(true);
  }
  expect(all).toEqual(before);
  expect(planDiscovery(event("custom", "after"), cards("task", 4)).fill([])).toEqual([]);
});

it("公开卡忽略上游多余信息，保留详情入口、验证方式与合法操作", () => {
  const all = selection().map((item) => ({
    ...item,
    private_notes: "不可展示",
    members: ["虚构成员"],
  }));
  const batch = planDiscovery(event("hackathon", "build"), all);
  const page = batch.fill(people(5));
  const seen = new Set<string>();
  for (const item of page) {
    if (item.kind === "person") continue;
    seen.add(item.kind);
    const source = all.find((card) => card.target_id === item.target_id)!;
    expect(item).toMatchObject({
      activity_id: source.activity_id,
      title: source.title,
      actions: source.actions,
    });
    expect(DiscoveryActivityCard.safeParse(item).success).toBe(true);
  }
  expect(seen).toEqual(new Set(["team", "project", "task", "session"]));
  expect(JSON.stringify(page)).not.toMatch(/author_id|source_version|private_notes|members/);
});

it("小批次也按时段穿插，人数始终不超本批上限，重复执行不占用原数组", () => {
  const accepted = Object.freeze(people(15));
  const all = Object.freeze(selection());
  for (const { template, phase } of cases) {
    for (let limit = 0; limit <= 12; limit++) {
      const batch = planDiscovery(event(template, phase), all, limit);
      const page = batch.fill(accepted);
      expect(page).toHaveLength(Math.min(limit, 10));
      expect(mix(page)[0]).toBe(batch.people);
    }
  }
  expect(planDiscovery(event("hackathon", "team"), all, 1).fill(accepted)[0]!.kind).toBe("team");
  expect(planDiscovery(event("hackathon", "demo"), all, 1).fill(accepted)[0]!.kind).toBe("project");
  expect(planDiscovery(event("hackathon", "build"), all, 1).fill(accepted)[0]!.kind).toBe("person");
});

it("间隙沿用上一段，不猜显示文案，旧晚宴按交流，缺时段用会前", () => {
  const gap = { ...event("hackathon", "team"), phase_gap: true };
  expect(planDiscovery(gap, selection()).people).toBe(4);
  for (const phase of ["dinner", "other", undefined]) {
    const context = event("academic", phase);
    delete context.profile.template_id;
    expect(planDiscovery(context, selection()).people).toBe(7);
  }
});

it("项目和人物各自按输入顺序补位，首批抽到的人和卡不会因下一次计算被修改", () => {
  const projects = cards("project", 12);
  const batch = planDiscovery(event("hackathon", "demo"), projects);
  const page = batch.fill([]);
  expect(page.map((item) => (item.kind === "project" ? item.target_id : null))).toEqual(
    projects.slice(0, 10).map((row) => row.target_id),
  );
  const first = page[0]!;
  if (first.kind !== "project") throw Error("未生成项目");
  first.gaps.length = 0;
  expect(batch.fill([])[0]).toMatchObject({ gaps: ["讲解"] });
  expect(projects[0]).toMatchObject({ gaps: ["讲解"] });
});

it("批次大小只取整张，空批及仅有第一张队伍或项目时不领人物", () => {
  const context = event("hackathon", "team");
  for (const limit of [-1, 0, Number.NaN, Infinity]) {
    const batch = planDiscovery(context, selection(), limit);
    expect(batch.people).toBe(0);
    expect(batch.fill(people(1))).toEqual([]);
  }
  for (const phase of ["team", "demo"]) {
    const batch = planDiscovery(event("hackathon", phase), selection(), 1.9);
    expect(batch.people).toBe(0);
    expect(batch.fill(people(1)).map((card) => card.kind)).toEqual([
      phase === "team" ? "team" : "project",
    ]);
  }
});

it("活动有多个板块时，来源以板块和目标共同确认，不能仅按标题或目标合并", () => {
  const first = cards("task", 1)[0]!;
  const other = { ...cards("task", 1)[0]!, target_id: first.target_id };
  const batch = planDiscovery(event("casual", "icebreak"), [first, other, first]);
  expect(batch.people).toBe(8);
  expect(batch.fill([])).toMatchObject([
    { kind: "task", activity_id: first.activity_id },
    { kind: "task", activity_id: other.activity_id },
  ]);
});

it("名次只公开比赛、赛道和名次，回顾不凭空授予浏览操作", () => {
  const project = cards("project", 1)[0]!;
  if (project.kind !== "project") throw Error("缺少测试项目");
  const input = {
    ...project,
    placements: project.placements.map((result) => ({ ...result, private_notes: "评委备注" })),
    actions: [],
  };
  const page = planDiscovery(event("academy", "after"), [input]).fill([]);
  expect(page[0]).toMatchObject({ kind: "project", actions: [], placements: project.placements });
  expect(DiscoveryActivityCard.safeParse(page[0]).success).toBe(true);
  expect(JSON.stringify(page)).not.toContain("private_notes");
});

it("名字和编号不决定布局，新编号和沿用旧编号都取显式属性", () => {
  const manual = event("custom", "after");
  Object.assign(manual.profile.phases[0]!, { period: "live", layout: "recruiting", label: "看展" });
  const arbitrary = event("academic", "stage-1");
  Object.assign(arbitrary.profile.phases[0]!, {
    period: "live",
    layout: "showcase",
    label: "报名",
  });
  expect(mix(planDiscovery(manual, selection()).fill(people(10)))).toEqual(team);
  expect(mix(planDiscovery(arbitrary, selection()).fill(people(10)))).toEqual(showcase);
  expect(mix(planDiscovery(manual, selection(), 10, true).fill(people(10)))).toEqual(review);
  arbitrary.profile.phases[0]!.period = "after";
  expect(mix(planDiscovery(arbitrary, selection()).fill(people(10)))).toEqual(review);
});
