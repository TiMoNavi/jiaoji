import { blockDefinition, type ActivityHomeModule } from "@jiaoji/schema";
import type { HomeEntry } from "../../entry";
import { localTime } from "../../time";

function prerequisite(
  item: Extract<ActivityHomeModule, { kind: "board" }>,
  modules: ActivityHomeModule[],
) {
  if (item.status !== "blocked" || !item.by_team) return;
  const choices = modules.filter(
    (row) => row.status !== "closed" && blockDefinition(row.kind).provides.includes("teams"),
  );
  const id = item.team_activity_id;
  const source = id
    ? choices.find((row) => row.activity_id === id)
    : choices.length === 1
      ? choices[0]
      : undefined;
  if (!source || source.status !== "available" || !("joined" in source) || source.joined) return;
  return { label: "先去组队", target: source.kind, activity_id: source.activity_id };
}

export default {
  describe(item, { data }) {
    if (item.kind !== "board") return null;
    const { team_activity_id: _source, ...visible } = item;
    const stopped = item.status === "readonly" || data.event.ended;
    const deadline = item.closes_at && localTime(item.closes_at, data.event.time_zone);
    return {
      visible,
      detail: stopped
        ? "全部作品"
        : item.submitted
          ? "已提交"
          : deadline
            ? `${deadline} 截止`
            : undefined,
      button: item.submitted || !item.actions.includes("submit") ? "看作品" : undefined,
      done: item.submitted,
      measureLast: true,
      blockedBy: prerequisite(item, data.activity?.modules ?? []),
    };
  },
} satisfies HomeEntry;
