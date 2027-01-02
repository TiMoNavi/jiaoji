import { randomUUID } from "node:crypto";
import {
  ActivityHomeModule,
  type ActivityView,
  type ContestSource,
  type ContestScoring,
} from "@jiaoji/schema";
import { expect, it } from "vitest";
import { progressOf } from "../src/cards/modules/contest";

const now = new Date("2035-08-12T01:00:00Z");
const root = { title: "纸桥赛", version: 0, open: true, links: {}, id: randomUUID() };
const sourceId = randomUUID();
function competition(
  source: ContestSource,
  scoring: ContestScoring,
): Extract<ActivityView, { kind: "contest" }> {
  return {
    ...root,
    kind: "contest",
    links: source === "entries" || source === "teams" ? { [source]: sourceId } : {},
    config: {
      source,
      scoring,
      judges: [],
      tracks: [],
      audience_votes: 1,
      closes_at: null,
      criteria: [{ id: randomUUID(), name: "稳定性", max: 10 }],
    },
    data: {
      entries: [{ id: randomUUID(), title: "纸桥甲", by: "二组", track: "", mine: false }],
      is_judge: true,
      my_votes: [],
      my_scores: {},
      published_at: null,
      results: null,
    },
  };
}

function situation(source: ContestSource, scoring: ContestScoring) {
  const views = new Map<string, ActivityView>();
  const view = competition(source, scoring);
  if (source === "entries")
    views.set(sourceId, {
      ...root,
      id: sourceId,
      kind: "board",
      config: { closes_at: null },
      data: { entries: [], by_team: false },
    });
  if (source === "teams")
    views.set(sourceId, {
      ...root,
      id: sourceId,
      kind: "team",
      config: { max_size: 4, closes_at: null },
      data: { teams: [], my_team_id: null, applied: [] },
    });
  const read = () => ActivityHomeModule.parse(progressOf(view, { now, views, ended: false }));
  return { read, view, views };
}

it.each(["entries", "teams", "members", "manual"] as const)(
  "来源 %s 只显示当前计分方式允许的操作",
  (source) => {
    const expected = {
      jury: ["view", "score"],
      audience: ["view", "vote"],
      manual: ["view"],
      combined: ["view", "vote", "score"],
    };
    for (const scoring of Object.keys(expected) as ContestScoring[]) {
      const { read, view } = situation(source, scoring);
      expect(read().actions).toEqual(expected[scoring]);
      view.data.published_at = now.toISOString();
      expect(read()).toMatchObject({ status: "completed", actions: ["view", "results"] });
      expect(JSON.stringify(read())).not.toContain("纸桥甲");
    }
  },
);

it.each(["teams", "entries"] as const)("关闭 %s 来源后不能再凭原名单展示投评入口", (source) => {
  const { read, views, view } = situation(source, "combined");
  views.clear();
  expect(read()).toMatchObject({ status: "blocked", actions: ["view"] });
  view.data.published_at = now.toISOString();
  expect(read()).toMatchObject({ status: "blocked", actions: ["view"], published: false });
});
