import { createElement } from "react";
import { expect, it } from "vitest";
import type { ContestResult } from "@jiaoji/schema";
import { ContestBlock } from "../src/modules/contest/member";
import { Standings } from "../src/modules/contest/standings";
import type { Contest } from "../src/activity-types";
import { base, member, at, render } from "./outcome-samples";

const row: ContestResult = {
  entry_id: "river",
  title: "桥下回声",
  by: "小舟队",
  track: "创意组",
  rank: 1,
  score: 86.5,
  judged_by: 2,
  votes: 15,
};
const match: Contest = {
  ...base,
  kind: "contest",
  title: "灯光设计赛",
  config: {
    source: "manual",
    scoring: "combined",
    tracks: ["创意组"],
    judges: [],
    criteria: [{ id: "a", name: "设计", max: 100 }],
    audience_votes: 3,
    closes_at: null,
  },
  data: {
    is_judge: false,
    published_at: at,
    entries: [],
    results: [row],
    my_scores: {},
    my_votes: [],
  },
};
const result = (activity = match) => render(createElement(ContestBlock, { ...member, activity }));
it("名次用公布时真实排名，跨赛道重复不算并列，榜首、并列、空缺和未排名不可按位置推断", () => {
  const rows = [
    { ...row, entry_id: "none", rank: null, judged_by: 0, score: null },
    row,
    { ...row, entry_id: "same", judged_by: 4 },
    { ...row, entry_id: "third", rank: 3, score: 83 },
    { ...row, entry_id: "last", rank: 4, score: 0 },
    { ...row, entry_id: "other", track: "实用组" },
  ];
  const html = result({ ...match, data: { ...match.data, results: rows } });
  for (const text of [
    "名次公布",
    "09:04",
    "灯光设计赛",
    "创意组",
    "实用组",
    "未排名",
    "2 位评委",
    "4 位评委",
    "15 票",
    "86.5",
    "尚无评分",
    member.code,
  ])
    expect(html).toContain(text);
  expect(html.match(/并列<\/small>/gu)).toHaveLength(2);
  expect(html.match(/data-medal="1"/gu)).toHaveLength(3);
  expect(html.match(/data-medal="3"/gu)).toHaveLength(1);
  expect(html).not.toMatch(/data-medal="(2|4)"/u);
});

it("手录按比分、得分和名次原样展示，不虚构评委；观众票独立计名次", () => {
  const score = { ...row, scoreline: "62 比 57", rank: null, score: 0, judged_by: 0 };
  const manual: Contest = {
    ...match,
    config: { ...match.config, scoring: "manual" },
    data: { ...match.data, results: [score] },
  };
  const html = result(manual);
  for (const label of ["62 比 57", "未排名", "0 分"]) expect(html).toContain(label);
  expect(html).not.toMatch(/位评委|15 票|data-medal/);
  const only = result({
    ...manual,
    data: { ...manual.data, results: [{ ...row, rank: 2, score: null }] },
  });
  expect(only).toContain('data-medal="2"');
  expect(only).not.toMatch(/未排名|尚未录入|位评委/);
  const audience = result({ ...match, config: { ...match.config, scoring: "audience" } });
  expect(audience).toContain("按观众票数排名");
  expect(audience).toMatch(/15<small> 票/);
  expect(audience).not.toMatch(/86.5|评委|提交评分/);
});

it("尚未公布、撤榜、来源关闭和到时前均无公开舞台，主办方草稿仍保留原预览", () => {
  const before = { ...match, data: { ...match.data, published_at: null } };
  const linked: Contest = {
    ...match,
    config: { ...match.config, source: "teams" },
    links: { teams: "closed" },
  };
  for (const activity of [
    before,
    linked,
    { ...match, open: false },
    { ...match, data: { ...match.data, results: null } },
  ])
    expect(result(activity)).not.toMatch(/jr-frame|桥下回声|86\.5/);
  const preview = render(createElement(Standings, { config: match.config, data: before.data }));
  expect(preview).toContain("桥下回声");
  expect(preview).not.toMatch(/jr-frame|名次公布/);
  const management = render(
    createElement(ContestBlock, { ...member, activity: match, organizer: true }),
  );
  expect(management).toContain("管理比赛");
});
