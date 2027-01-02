import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { type ProfileCandidate, type SkillChartRef } from "@jiaoji/schema";
import { createToolApi } from "@jiaoji/server";
import { expect, it, vi } from "vitest";
import { skillChart } from "../src/charts";
import { chartRows } from "../src/charts/rows";
import type { JournalRecord } from "../src/journal";
import { batch } from "../src/journal/validate";
import { createMatchTools } from "../src/tools";
import { guarded } from "./fixtures/authorized-dialogue";
import { fact } from "./fixtures/evidence-input";

function setup({ journal, s, policy, sources }: ReturnType<typeof guarded>) {
  const rows: JournalRecord[] = [];
  const settings = { visibility: "members", hidden: "" };
  vi.spyOn(journal, "session").mockResolvedValue(rows);
  vi.spyOn(journal, "save").mockImplementation(async (entries) => {
    const records = batch(entries).map((item) => ({ ...item, reaction: null, createdAt: s.at }));
    rows.push(...records);
    return records;
  });
  vi.spyOn(journal, "excluded").mockResolvedValue(new Set());
  s.other.display_name = "乔木";
  s.me.display_name = "林禾";
  sources.events.gates.mockImplementation(async () => ({
    events: [
      {
        id: s.eventId,
        status: "published",
        people_visibility: settings.visibility,
        ends_at: s.ended ? s.at.toISOString() : null,
      },
    ],
  }));
  Object.assign(policy, {
    reviewExposure: async (ids: string[]) => new Set(ids.filter((id) => id !== settings.hidden)),
  });
  policy.sources.signups.membership = async () => ({
    member: { event_id: s.eventId, state: "active", role: "member", duties: [], joined_at: null },
  });
  return { settings, rows };
}

function workshop() {
  const state = guarded({} as Db);
  const { settings, rows } = setup(state);
  const { policy, s, owner, sessions, match } = state;
  const read = (kind: SkillChartRef["kind"], id = s.target) =>
    skillChart(
      policy,
      {
        user_id: s.actor,
        chart: {
          kind,
          conversation_id: owner.conversationId,
          event_id: s.eventId,
          ...(kind === "event" ? {} : { person_id: id }),
        },
      },
      sessions,
    );
  const tools = createToolApi(createMatchTools(match));
  const call = (name: string, input: unknown) =>
    tools.call({
      owner: { ...owner, turn: 1 },
      name,
      namespace: name.startsWith("ui_") ? "ui" : "match",
      input,
    });
  return { ...state, settings, rows, read, call };
}

it("单人按事实计格，原文、栏目、实作和自述可逐条核对。兴趣、私密和未确认的标签不算", () => {
  const done = fact("负责室内定位和现场测试");
  const offer = fact("我会室内定位", "offer");
  const skills = {
    ...fact("室内定位、嵌入式", "identity"),
    block: "about",
    tags: ["室内定位", "嵌入式", "不在原文"],
  };
  const extra = [fact("不会电路设计"), fact("做过许多木工", "interest"), fact("想找外壳设计师")];
  const cite = [done, offer, skills, ...extra];
  const source: ProfileCandidate = {
    user_id: randomUUID(),
    pub_no: 1,
    cite,
    rank: [...cite, fact("只许排序")],
  };
  const rows = chartRows([source], "person");
  const indoor = rows.find((row) => row.skill === "室内定位")!;
  expect(indoor.count).toBe(3);
  expect(indoor.evidence.map(({ kind }) => kind)).toEqual(["practice", "statement", "statement"]);
  expect(indoor.evidence[0]).toMatchObject({
    quote: done.text,
    source: "已发布画像 · 经历",
    fact_id: done.id,
  });
  expect(rows.map((row) => row.skill)).toEqual(["室内定位", "现场测试", "嵌入式"]);
  expect(JSON.stringify(rows)).not.toMatch(/只许排序|不会|木工|想找|不在原文/);
  source.cite.push({ ...done, text: "同编号冲突" });
  expect(chartRows([source], "person").find((row) => row.skill === "室内定位")?.count).toBe(2);
});

it("和声、协调不拆词，自己的项目、自己列的能力和学习意愿分开", () => {
  const allowed = [
    fact("负责和声与现场协调"),
    fact("我会和声", "offer"),
    fact("为校园导览绘制过分层路线图"),
  ];
  const other = [
    "想学编曲",
    "团队负责拍摄",
    "队友设计过海报",
    "希望参加海报设计",
    "我正在学日语",
    "小李参与项目管理",
    "我看过电子琴演奏",
    "没做过服装设计",
    "听说过室内定位",
  ];
  const cite = [...allowed, ...other.map((text) => fact(text)), fact("想学和声", "offer")];
  const profile = { user_id: randomUUID(), pub_no: 1, rank: cite, cite };
  const rows = chartRows([profile], "person");
  expect(rows.map(({ skill, count }) => [skill, count])).toEqual([
    ["和声", 2],
    ["现场协调", 1],
    ["分层路线图", 1],
  ]);
  expect(rows[0]?.evidence.map((item) => item.kind)).toEqual(["practice", "statement"]);
  expect(rows.at(-1)?.evidence[0]?.quote).toBe(allowed[2]!.text);
});

it("可提供、近况、个人介绍里的实作均用实心，自述才用空心，别人的事和意愿不算", () => {
  const offer = { ...fact("我做过室内定位", "offer"), category: "experience" as const };
  const now = { ...fact("本人调试过室内定位", "now"), block: "about" };
  const about = { ...fact("我曾负责室内定位", "identity"), block: "about" };
  const claim = fact("我会室内定位", "evidence");
  const other = [
    "我愿意做室内定位",
    "我没有做过室内定位",
    "团队做过室内定位",
    "听说过室内定位",
    "朋友做过室内定位",
    "我做过室内定位，朋友负责测试",
  ];
  const cite = [offer, now, about, claim, ...other.map((text) => fact(text, "offer"))];
  const profile = { user_id: randomUUID(), pub_no: 1, rank: cite, cite };
  const rows = chartRows([profile], "person");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ skill: "室内定位", count: 4 });
  expect(rows[0]?.evidence.map(({ kind, quote }) => [kind, quote])).toEqual([
    ["practice", offer.text],
    ["practice", now.text],
    ["practice", about.text],
    ["statement", claim.text],
  ]);
});

it.each([
  "我做过室内定位，我会手绘",
  "我会手绘，我做过室内定位",
  "我会手绘，也做过室内定位",
  "我做过室内定位、我也会手绘",
  "我会手绘；在校园里调试过室内定位",
])("同一条原话“%s”的实心和空心分开判断，标签不能串到其他分句", (text) => {
  const original = { ...fact(text, "now"), block: "about" };
  for (const tags of [[], ["室内定位", "手绘"]]) {
    const cite = [{ ...original, tags }];
    const rows = chartRows(
      [{ user_id: randomUUID(), pub_no: 1, rank: [original], cite }],
      "person",
    );
    expect(rows).toHaveLength(2);
    for (const [skill, kind] of [
      ["室内定位", "practice"],
      ["手绘", "statement"],
    ]) {
      const row = rows.find((entry) => entry.skill === skill)!;
      expect(row.count).toBe(1);
      expect(row.evidence).toMatchObject([{ fact_id: original.id, quote: text, kind }]);
    }
  }
});

it.each(["我做过室内定位，我会室内定位", "我会室内定位，也做过室内定位"])(
  "同一条原话“%s”提到同一项能力仍只计一格，保留实作",
  (text) => {
    const cite = [fact(text, "offer")];
    const rows = chartRows([{ user_id: randomUUID(), pub_no: 1, rank: cite, cite }], "person");
    expect(rows).toMatchObject([
      { skill: "室内定位", count: 1, evidence: [{ quote: text, kind: "practice" }] },
    ]);
  },
);

it("并列的技能沿用前一个动作，下一分句单独判断", () => {
  const cite = [fact("我负责室内定位和现场测试，我会手绘、排版")];
  const rows = chartRows([{ user_id: randomUUID(), pub_no: 1, rank: cite, cite }], "person");
  expect(rows.map(({ skill, evidence }) => [skill, evidence[0]?.kind])).toEqual([
    ["室内定位", "practice"],
    ["现场测试", "practice"],
    ["手绘", "statement"],
    ["排版", "statement"],
  ]);
});

it("参与了产品设计与负责产品设计合并计格，保留两条完整原话和出处", () => {
  const first = fact("我负责产品设计，做过街区导览。");
  const second = fact("我做过路线图，参与了产品设计。");
  const cite = [first, second, fact("我会手绘", "offer")];
  const person = { user_id: randomUUID(), pub_no: 1, rank: cite, cite };
  const rows = chartRows([person], "person");
  expect(rows.map(({ skill, count }) => [skill, count])).toEqual([
    ["产品设计", 2],
    ["街区导览", 1],
    ["路线图", 1],
    ["手绘", 1],
  ]);
  expect(rows[0]?.evidence).toMatchObject(
    [first, second].map(({ id, text }) => ({
      fact_id: id,
      quote: text,
      source: "已发布画像 · 经历",
      kind: "practice",
    })),
  );
  expect(chartRows([person], "event").find((row) => row.skill === "产品设计")?.count).toBe(1);
});

it("自述和实作各计一格，财务分析和用户访谈各有两条依据", () => {
  const cite = [
    fact("我会财务分析，也会用户访谈。", "offer"),
    fact("我做过财务分析，参与了用户访谈。"),
    fact("我会路演辅导", "offer"),
  ];
  const rows = chartRows([{ user_id: randomUUID(), pub_no: 1, rank: cite, cite }], "person");
  expect(
    rows.map(({ skill, count, evidence }) => [skill, count, evidence.map((item) => item.kind)]),
  ).toEqual([
    ["财务分析", 2, ["statement", "practice"]],
    ["用户访谈", 2, ["statement", "practice"]],
    ["路演辅导", 1, ["statement"]],
  ]);
});

it("只去除动作后的独立助词，保留完整词和同一事实编号，不把否定或他人动作算给本人", () => {
  const cite = [
    fact("我负责了产品设计，也参与过产品设计。"),
    fact("本人完成了产品设计。"),
    fact("我曾负责过产品设计。"),
    fact("我负责着产品设计。"),
    fact("我负责了解用户需求。"),
    fact("我负责过程管理和过渡动画。"),
    fact("我负责过场动画。"),
    fact("我负责过山车模型。"),
    fact("我负责过场地搭建。"),
    fact("我没有参与过产品设计。"),
    fact("我负责手绘，朋友参与了产品设计。"),
    fact("团队完成了产品设计。"),
  ];
  const rows = chartRows([{ user_id: randomUUID(), pub_no: 1, rank: cite, cite }], "person");
  expect(rows.map(({ skill, count }) => [skill, count])).toEqual([
    ["产品设计", 4],
    ["了解用户需求", 1],
    ["过程管理", 1],
    ["过渡动画", 1],
    ["过场动画", 1],
    ["过山车模型", 1],
    ["场地搭建", 1],
  ]);
  expect(rows[0]?.evidence.map((entry) => entry.fact_id)).toEqual(
    cite.slice(0, 4).map(({ id }) => id),
  );
});

it("长经历不从另一句自述里借标签", () => {
  const cite = [fact("我做过" + "很长的项目介绍".repeat(8) + "，我会手绘")];
  const rows = chartRows([{ user_id: randomUUID(), pub_no: 1, rank: cite, cite }], "person");
  expect(rows).toMatchObject([{ skill: "手绘", count: 1, evidence: [{ kind: "statement" }] }]);
});

it("相同姓名照样分别计数，同一人的重复依据不增加总人数，最多展示 60 项", () => {
  const people = Array.from({ length: 2 }, () => {
    const cite = [fact("负责和声"), fact("我会和声", "offer")];
    return { user_id: randomUUID(), pub_no: 1, display_name: "小乔", rank: cite, cite };
  });
  for (let i = 0; i < 65; i++) people[0]!.cite.push(fact("我会技能" + i, "offer"));
  const rows = chartRows(people, "event");
  expect(rows).toHaveLength(60);
  expect(rows[0]).toMatchObject({ skill: "和声", count: 2 });
  expect(rows[0]!.evidence).toHaveLength(4);
});

it("只有这个对话实际交过的人可读，双方图左自己右对方，授权变化时拒绝", async () => {
  const { read, browse, s, chat } = workshop();
  await expect(read("pair")).rejects.toMatchObject({ code: "forbidden" });
  await browse();
  const one = await read("person");
  expect(one.people).toEqual([{ id: s.target, name: "乔木", self: false }]);
  expect(one.rows[0]?.evidence[0]?.quote).toBe(s.other.cite[0]?.text);
  const pair = await read("pair");
  expect(pair.people.map((p) => p.name)).toEqual(["你", "乔木"]);
  expect(pair.rows.some((row) => row.evidence.some((entry) => entry.person_id === s.actor))).toBe(
    true,
  );
  await expect(read("person", randomUUID())).rejects.toMatchObject({ code: "forbidden" });
  s.members[1]!.admission_id = randomUUID();
  await expect(read("person")).rejects.toMatchObject({ code: "forbidden" });
  expect(chat).not.toHaveBeenCalled();
});

it("全场不截断到24人，同一个人多条原文只计一人，不给看人或申请的权限", async () => {
  const { s, read, settings, rows, claim, chat, policy } = workshop();
  for (let i = 0; i < 30; i++) {
    const id = randomUUID();
    const facts = [fact("我会室内定位", "offer"), fact("负责室内定位")];
    s.people.push({ user_id: id, pub_no: 1, display_name: "成员" + i, rank: facts, cite: facts });
    s.members.push({ id, admission_id: randomUUID(), role: "member" });
  }
  settings.hidden = s.members.at(-1)!.id;
  const page = vi.spyOn(policy.sources.profiles, "matchPage");
  const all = await read("event");
  const indoor = all.rows.find((row) => row.skill === "室内定位")!;
  expect(indoor.count).toBe(29);
  expect(indoor.evidence).toHaveLength(58);
  expect(all.people.some((person) => person.id === settings.hidden)).toBe(false);
  await expect(read("person", indoor.evidence[0]!.person_id)).rejects.toMatchObject({
    code: "forbidden",
  });
  expect(rows).toHaveLength(0);
  expect(claim).not.toHaveBeenCalled();
  expect(page).not.toHaveBeenCalled();
  expect(chat).not.toHaveBeenCalled();
  settings.visibility = "organizer";
  await expect(read("event")).rejects.toMatchObject({ code: "forbidden" });
});

it("人员在统计中途撤回从全场消失，未发布者连空图也不能读", async () => {
  const { s, policy, read } = workshop();
  const original = policy.sources.profiles.matchEvidence;
  let calls = 0;
  policy.sources.profiles.matchEvidence = async (query) => {
    if (++calls === 2) s.people = [s.me];
    return original(query);
  };
  expect((await read("event")).people.some((person) => person.id === s.target)).toBe(false);
  s.published = false;
  await expect(read("event")).rejects.toMatchObject({ code: "forbidden" });
});

it("MCP 真正发的是图表引用和申请入口，不传正文、计数、联系方式或对话草稿", async () => {
  const { call, browse, s, owner, rows } = workshop();
  const person_id = s.target;
  await browse();
  const result = await call("ui_show_skills", { kind: "person", person_id });
  expect(result.directives).toEqual([
    {
      tool: "ui.show_skills",
      args: {
        kind: "person",
        person_id,
        event_id: s.eventId,
        conversation_id: owner.conversationId,
      },
    },
  ]);
  expect(JSON.stringify(result)).not.toMatch(/室内定位|乔木|evidence|quote|count/);
  await expect(
    call("match_introduce", { id: s.target, note: "主对话不能写申请" }),
  ).rejects.toThrow();
  const window = await call("match_introduce", { id: s.target });
  expect(window.output).toMatchObject({ value: { status: "opened" } });
  expect(window.directives).toMatchObject([
    {
      tool: "ui.open_person",
      args: {
        application: true,
        person: { id: person_id, recommendation_id: rows[0]?.recommendationId },
      },
    },
  ]);
  expect(JSON.stringify(window)).not.toContain("intro_draft");
  expect(rows).toHaveLength(1);
});
