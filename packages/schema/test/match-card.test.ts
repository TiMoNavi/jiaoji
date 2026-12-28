import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  MatchPersonCard,
  PlanetPeople,
  ProfileData,
  matchCardText,
  matchPersonCard,
  newBlockId,
  newFactId,
  type ProfileFact,
} from "../src";

function row(block: string, data: Record<string, unknown>, extra: Partial<ProfileFact> = {}) {
  return {
    id: newFactId(),
    block,
    data,
    role: "evidence",
    status: "confirmed",
    text: "同场资料",
    source: { kind: "withheld" },
    ...extra,
  };
}

function project(facts: ReturnType<typeof row>[], hidden?: string) {
  const page = ProfileData.parse({
    schemaVersion: 2,
    owner: { displayName: "乔木" },
    facts,
    layout: {
      template: "manual",
      blocks: facts.map((fact) => ({
        id: newBlockId(),
        type: fact.block,
        factIds: [fact.id],
        hidden: fact.id === hidden,
      })),
    },
    meta: { view: "event", publishedNo: 1 },
  });
  return MatchPersonCard.parse(matchPersonCard(page, []));
}

it("保留词块、数据的统计口径、经历的原分工和整句兴趣", () => {
  const stats = { value: "18 场", label: "社区活动", basis: "团队去年合计" };
  const card = project([
    row("about", { kind: "tags", tags: ["地图", "室内导航", "地图"] }),
    row("strengths", { word: "轨迹校准" }),
    row("stats", stats),
    row("experience", {
      period: "2025 年",
      location: "杭州",
      title: "拐角导航",
      contribution: "member",
      details: [["负责", { emphasis: "蓝牙测距" }]],
    }),
    row("interests", { title: "徒步", note: "每周看不同的河岸" }),
  ]);
  expect(card.tags).toEqual(["地图", "室内导航"]);
  expect(card.strengths).toEqual(["轨迹校准"]);
  expect(card.stats).toEqual([stats]);
  expect(card.timeline).toEqual([
    {
      period: "2025 年",
      location: "杭州",
      title: "（参与）拐角导航",
      detail: "负责蓝牙测距",
    },
  ]);
  expect(card.interests).toEqual([{ title: "徒步", detail: "每周看不同的河岸" }]);
});

it("仅兴趣的卡片不补空栏目，隐藏、未确认、私有和联系方式不会从新字段漏出", () => {
  const hidden = row("interests", { title: "隐藏" });
  const card = project(
    [
      row("about", { kind: "tags", tags: ["社交账号：demo", "ＶＸ：demo"] }),
      row("strengths", { word: "已撤回" }, { status: "withdrawn" }),
      row("experience", { title: "只有自己" }, { audience: "owner" }),
      row("interests", { title: "只给朋友" }, { audience: "connected" }),
      row("interests", { title: "草稿" }, { status: "draft" }),
      row("stats", { value: "30", label: "缺少口径" }),
      row("stats", { value: "30", label: "年度统计", basis: "联系我：demo" }),
      row("interests", { title: "听鸟鸣", note: "微博：demo" }),
      hidden,
    ],
    hidden.id,
  );
  expect(card).toEqual({
    identity: [],
    tagline: "",
    offers: [],
    work: [],
    needs: [],
    interests: [{ title: "听鸟鸣" }],
  });
});

it("兴趣与简介中的社交账号连同所在的整句去掉，保留普通工作经历", () => {
  for (const line of [
    "我的微信是demo_only",
    "小红书为demo_only",
    "微博叫demo_only",
    "抖音搜demo_only",
    "知乎名是demo_only",
  ]) {
    const card = project([row("interests", { title: "划船", note: line })]);
    expect(card.interests).toEqual([{ title: "划船" }]);
    expect(matchCardText(line)).toBe("");
  }
  expect(matchCardText("我做过微信小程序")).toBe("我做过微信小程序");
});

it("经历短句只跟随确认过的可引用条目，否则保留完整首句", () => {
  const data = { title: "导路手环", description: "负责手环外壳，测试由同伴完成" };
  const detail = "负责手环外壳";
  const rows = [
    row("projects", data, { cardSummary: "负责外壳" }),
    row("projects", data),
    row("projects", data, { cardSummary: "联系方式：微信号 demo" }),
    row("projects", data, { cardSummary: "负责外壳", aiUse: ["build"] }),
    row("projects", { title: "我负责的部分", note: "走了三遍，画出路线图" }),
    row("experience", { title: "寻路", details: [["测试了转角，", "但未达到目标"]] }),
  ];
  expect(project(rows).timeline?.map((x) => x.detail ?? x.title)).toEqual([
    "负责外壳",
    detail,
    detail,
    detail,
    "走了三遍",
    "测试了转角，但未达到目标",
  ]);
});

it("没有分句时保留完整作品和原文，不改写成半句话", () => {
  const card = project([row("projects", { title: "潮汐", description: "很".repeat(499) + "长" })]);
  expect(card.work).toEqual([]);
  expect(card.timeline?.[0]?.detail).toHaveLength(500);
});

it.each([
  ["若有经费，我负责上线", "若有经费，我负责上线"],
  ["我负责上线，若有经费", "我负责上线，若有经费"],
  ["我负责上线，预算允许的话。次年换了项目。", "我负责上线，预算允许的话。"],
  ["如果能借到设备，我会试装。后来改了方案。", "如果能借到设备，我会试装。"],
  ["在地图上线之前，我画过路线。交付后转给同事。", "在地图上线之前，我画过路线。"],
  ["试点期间，负责采集路线", "试点期间，负责采集路线"],
  ["验收通过后，才会安排发布", "验收通过后，才会安排发布"],
  ["完成过部署，实际未通过验收。后来调整了配置。", "完成过部署，实际未通过验收。"],
  ["我负责上线，其实只是上测试环境", "我负责上线，其实只是上测试环境"],
  ["负责绘图，伙伴试走。改了两版，但还没定稿。", "负责绘图"],
  ["当过绘图员，参与两次修订", "当过绘图员"],
  ["整理了若干底图，补画了地标", "整理了若干底图"],
])("旧经历按第一句判断条件、时间和转折，保留原意：%s", (description, expected) => {
  const card = project([row("projects", { title: "地图", description })]);
  expect(card.timeline?.[0]?.detail).toBe(expected);
});

it("旧经历的换行不能拆散前置或后置条件、时间和否定", () => {
  const entry = (...details: unknown[]) => row("experience", { title: "地图", details });
  const card = project([
    entry("若有经费，", "我负责上线"),
    entry("我负责上线", ["，若有", { emphasis: "经费" }]),
    entry("试点期间，", "我负责采样", "另一项独立工作"),
    entry("曾经发布，", "但只供内部测试。", "另有一项计划。"),
    entry("我负责上线", "若有经费"),
    entry("整理路标", "绘制地图"),
    entry("绘制地图。", "若有经费，我负责上线"),
    entry("若有经费，", "我负责上线，微信号：demo"),
  ]);
  expect(card.timeline?.map((item) => item.detail)).toEqual([
    "若有经费，我负责上线",
    "我负责上线，若有经费",
    "试点期间，我负责采样",
    "曾经发布，但只供内部测试。",
    "我负责上线\n若有经费",
    "整理路标",
    "绘制地图",
    undefined,
  ]);
  expect(card.work).toContain("地图：若有经费，我负责上线");
  expect(card.work).not.toContain("地图：我负责上线");
  expect(card.work.join("")).not.toContain("微信号");
});

it("只在旧原文以本条经历标题起头时取首个分句，保留归属、否定和数字", () => {
  const data = { title: "地图开发", contribution: "member" };
  const old = (text: string) => row("experience", data, { text });
  const card = project([
    old("地图开发：定位校准，后续测试"),
    old("地图开发 : 测了 2,500 个路口；同伴负责复核"),
    old("地图开发：调试定位，但还未通过实地测试"),
    old("地图开发：定位校准，联系方式：微信号 demo"),
    old("地图开发组：同伴画过地图"),
    old("同场资料"),
    old("地图开发"),
  ]);
  expect(card.timeline?.every((item) => item.title === "（参与）地图开发")).toBe(true);
  expect(card.timeline?.map((item) => item.detail)).toEqual([
    "定位校准",
    "测了 2,500 个路口",
    "调试定位，但还未通过实地测试",
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});

it("详情和本人确认的短句优先，旧原文不绕开敏感字段检查", () => {
  const title = "地图开发";
  const text = "地图开发：旧分句，别的说明";
  const card = project([
    row("projects", { title }, { text, cardSummary: "校准路口" }),
    row("projects", { title, description: "补画路口，标注坡道" }, { text }),
    row("projects", { title, note: "微信号：demo" }, { text }),
    row("interests", { title }, { text }),
  ]);
  expect(card.timeline?.map((item) => item.detail)).toEqual(["校准路口", "补画路口", undefined]);
  expect(card.interests).toEqual([{ title }]);
});

it("星球只交付本次阅读所需的字段，名单不可见或暂停时不能携带人名", () => {
  const item = { id: randomUUID(), recommendation_id: randomUUID(), display_name: "知遥" };
  const data = { event_id: randomUUID(), visible: true, paused: false, items: [item] };
  expect(PlanetPeople.parse(data)).toEqual(data);
  for (const change of [
    { visible: false },
    { paused: true },
    { items: Array(25).fill(item) },
    { items: [{ ...item, needs: ["不在名单里传"] }] },
  ])
    expect(PlanetPeople.safeParse({ ...data, ...change }).success).toBe(false);
});
