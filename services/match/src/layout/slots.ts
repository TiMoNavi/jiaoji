import type { EventContext } from "@jiaoji/schema";

const kinds = ["person", "team", "project", "program"] as const;
type Slot = (typeof kinds)[number];
const weights = {
  welcome: { person: 7, team: 1, project: 0, program: 2 },
  team: { person: 4, team: 5, project: 0, program: 1 },
  workshop: { person: 5, team: 1, project: 2, program: 2 },
  showcase: { person: 4, team: 0, project: 5, program: 1 },
  review: { person: 7, team: 0, project: 3, program: 0 },
};

export const pageSize = 10;

// 活动服务已处理手动切换和时段间隙。六种模板按时段编号归类，显示名可由主办方修改。
function proportions(phase: EventContext["current_phase"]) {
  switch (phase) {
    case "after":
      return weights.review;
    case "team":
      return weights.team;
    case "build":
    case "session":
    case "during":
    case "talk":
    case "panel":
    case "group":
      return weights.workshop;
    case "demo":
    case "expo":
    case "wrap":
      return weights.showcase;
    default:
      return weights.welcome;
  }
}

// 每步取距离应得份额最远的一类。整批十张符合比例，短批次仍然交错显示。
export function slots(event: EventContext, limit: number) {
  const shares = proportions(event.current_phase);
  const deficit = { person: 0, team: 0, project: 0, program: 0 };
  const result: Slot[] = [];
  for (let index = 0; index < limit; index++) {
    let highest: Slot = "person";
    for (const kind of kinds) {
      deficit[kind] += shares[kind];
      if (deficit[kind] > deficit[highest]) highest = kind;
    }
    deficit[highest] -= pageSize;
    result.push(highest);
  }
  return result;
}
