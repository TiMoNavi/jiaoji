import type { Display } from "../../module-view";
import type { Contest } from "../../activity-types";
import { contestScoring } from "@jiaoji/schema";

export default {
  brief: (item) => {
    const participants = item.data.entries.length + " 个参赛";
    const { results } = item.data;
    if (!results) return participants;
    const method = contestScoring(item.config);
    if (method === "manual")
      return (
        participants +
        " · 已录 " +
        (item.data.manual?.length ??
          results.filter((row) => row.rank || row.score !== null || row.scoreline).length) +
        " 项"
      );
    if (method === "jury" || !item.config.audience_votes)
      return participants + " · 已评 " + results.filter((row) => row.judged_by).length + " 项";
    return participants + " · " + results.reduce((sum, row) => sum + row.votes, 0) + " 票";
  },
  detachMessage: (item) =>
    "“" + item.title + "”会改成由你录入参赛名单。已计分的参赛项和已公布的成绩会保留。",
  status: (item) => (item.data.published_at ? "名次已公布" : undefined),
  ended: "活动已结束",
} satisfies Display<Contest>;
