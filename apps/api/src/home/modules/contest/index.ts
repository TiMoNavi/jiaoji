import { blockDefinition } from "@jiaoji/schema";
import type { HomeEntry } from "../../entry";

export default {
  describe(item) {
    if (item.kind !== "contest") return null;
    const vote = item.actions.includes("vote") && item.remaining !== 0;
    return {
      detail: item.published
        ? "看结果"
        : item.voted
          ? `已投 ${item.voted} 票`
          : vote
            ? "进行中"
            : undefined,
      button: item.published ? "看结果" : !vote ? "看比赛" : undefined,
      done: item.voted === undefined ? undefined : item.voted > 0,
    };
  },
  fallback(slots) {
    const entry = slots.find(
      ({ value }) => value.activity && blockDefinition(value.kind).provides.includes("entries"),
    );
    if (entry) return { target: entry.value.kind, label: "看作品" };
  },
} satisfies HomeEntry;
