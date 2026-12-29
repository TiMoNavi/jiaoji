import type { Display } from "../../module-view";
import type { Contest } from "../../activity-types";

export default {
  brief: (item) => item.config.judges.length + " 位评委",
  status: (item) => (item.data.published_at ? "名次已公布" : undefined),
  ended: "仅评委可打分",
} satisfies Display<Contest>;
