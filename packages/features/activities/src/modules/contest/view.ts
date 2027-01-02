import type { Display } from "../../module-view";
import type { Contest } from "../../activity-types";
import { contestScoring } from "@jiaoji/schema";

export default {
  brief: (item) => {
    const { results, published_at, entries, manual } = item.data;
    const participants = (published_at && results ? results : entries).length + " 项参赛";
    if (!results) return participants;
    const method = contestScoring(item.config);
    if (method === "manual")
      return (
        participants +
        " · 已录 " +
        (published_at || !manual
          ? results.filter((row) => row.rank || row.score !== null || row.scoreline).length
          : manual.length) +
        " 项"
      );
    const totals = [participants];
    if (method !== "audience")
      totals.push("已评 " + results.filter((row) => row.judged_by).length + " 项");
    if (method !== "jury" && item.config.audience_votes)
      totals.push(results.reduce((sum, row) => sum + row.votes, 0) + " 票");
    return totals.join(" · ");
  },
  detachMessage: (item) =>
    "“" + item.title + "”会改成由你录入参赛名单。已计分的参赛项和已公布的成绩会保留。",
  status: (item) => (item.data.published_at ? "名次已公布" : undefined),
  ended: "活动已结束",
} satisfies Display<Contest>;
