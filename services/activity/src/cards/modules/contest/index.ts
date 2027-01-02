import {
  blockDefinition,
  contestScoring,
  contestSource,
  type ActivityHomeAction,
  type ActivityHomeModule,
  type ActivityView,
} from "@jiaoji/schema";
import type { CardSnapshot } from "../../snapshot";
import { base } from "../../progress";
import { isUpcoming } from "../../../opening";

type Competition = Extract<ActivityView, { kind: "contest" }>;
type State = Pick<CardSnapshot, "views" | "ended" | "now">;

function participation(view: Competition, snapshot: State) {
  const source = contestSource(view.config);
  const linked = source === "teams" || source === "entries";
  const id = linked ? view.links[source] : undefined;
  const provider = id ? snapshot.views.get(id) : undefined;
  const ready = !linked || !!(provider && blockDefinition(provider.kind).provides.includes(source));
  const own = view.config.opens_at ?? null;
  const start = provider && "opens_at" in provider.config ? provider.config.opens_at : null;
  const opens_at = start && (!own || Date.parse(start) > Date.parse(own)) ? start : own;
  const until = view.config.closes_at;
  const closed = !!until && Date.parse(until) <= snapshot.now.getTime();
  const upcoming = !closed && ready && isUpcoming({ opens_at }, snapshot.now);
  const blocked = !ready || !view.data.entries.length;
  return { ready, opens_at, closed, upcoming, blocked };
}

export function progressOf(view: ActivityView, snapshot: State): ActivityHomeModule {
  if (view.kind !== "contest") throw new Error("入口与板块类型不一致");
  const { data, config } = view;
  const { ready, opens_at, closed, upcoming, blocked } = participation(view, snapshot);
  const published = ready && Boolean(data.published_at);
  const scoring = contestScoring(config);
  const voting = config.audience_votes > 0 && (scoring === "audience" || scoring === "combined");
  const judging = scoring === "jury" || scoring === "combined";
  const remaining = voting ? Math.max(0, config.audience_votes - data.my_votes.length) : 0;
  const others = data.entries.filter((entry) => !entry.mine);
  const fresh = others.some((entry) => !data.my_votes.includes(entry.id));
  const actions: ActivityHomeAction[] = ["view"];
  if (published) actions.push("results");
  if (!published && !blocked && !upcoming && !closed) {
    if (!snapshot.ended && fresh && remaining) actions.push("vote");
    if (!snapshot.ended && voting && data.my_votes.length) actions.push("unvote");
    if (judging && data.is_judge && others.length) actions.push("score");
  }
  const status = published
    ? "completed"
    : upcoming
      ? "upcoming"
      : blocked
        ? "blocked"
        : actions.length > 1
          ? "available"
          : "readonly";
  return {
    ...base(view, status, actions),
    kind: view.kind,
    voted: voting ? data.my_votes.length : 0,
    remaining,
    judged: judging ? Object.keys(data.my_scores).length : 0,
    is_judge: judging && data.is_judge,
    published,
    opens_at,
    closes_at: config.closes_at,
  };
}

export default { progress: progressOf };
