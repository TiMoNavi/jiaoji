import { activityPerson, contestSource, contestScoring, type ActivityView } from "@jiaoji/schema";
import type { AssistantQuery, AssistantReader } from "../../assistant-data";
import { contestTiming } from "./rules";
import { isUpcoming } from "../../opening";

type View = Extract<ActivityView, { kind: "contest" }>;
function sourceOpen({ config, links }: View, query: AssistantQuery) {
  const source = contestSource(config);
  return source === "members" || source === "manual" || query.opened(links[source], source);
}

function placing(view: View, query: AssistantQuery) {
  const { data, config, links } = view,
    source = contestSource(config);
  if (!data.published_at || !query.personId || isUpcoming(config, query.now)) return [];
  if (source !== "entries" && source !== "teams") return [];
  if (!sourceOpen(view, query)) return [];
  const ids = query.entriesForPerson(links[source]);
  return (data.results ?? [])
    .filter((row) => ids.has(row.entry_id))
    .map(({ title, track, rank }) => ({ title, track, rank }));
}

function overview(view: View, query: AssistantQuery) {
  const { config, data, title } = view;
  const available = sourceOpen(view, query) && !isUpcoming(config, query.now);
  const source = contestSource(config);
  const linked = source === "entries" || source === "teams";
  // 助手视图会移除所有名单。只有服务明确核准的零才表示无人参赛。
  const count = available ? data.entry_count : undefined;
  const publicResults = available && data.published_at && linked && data.results;
  const scoring = contestScoring(config);
  return {
    name: title,
    open:
      count !== undefined &&
      !data.published_at &&
      !contestTiming(config, query.now) &&
      scoring !== "manual",
    closes_at: config.closes_at,
    tracks: config.tracks,
    criteria: config.criteria.map((item) => `${item.name}（满分 ${item.max}）`),
    votes_per_person: scoring === "jury" || scoring === "manual" ? 0 : config.audience_votes,
    ...(count === undefined ? {} : { entry_count: count }),
    // 管理者视图还可能包含评委分和手填草稿。只取已公布摘要，不把手填名单当作公开作品。
    results: publicResults
      ? publicResults.map(({ title, by, track, rank, votes }) => ({
          title,
          by,
          track,
          rank,
          votes,
        }))
      : null,
  };
}

export default {
  read(query) {
    const boards = query.views.filter((view) => view.kind === "contest");
    if (query.tool === activityPerson.name)
      return { results: boards.flatMap((view) => placing(view, query)) };
    const contests = boards.map((view) => overview(view, query));
    if (!boards.length) return { contests, note: "这场活动没有开比赛" };
    return {
      contests,
      ...(contests.some((row) => row.entry_count === undefined)
        ? { note: "部分比赛的参赛人数暂时无法核对" }
        : {}),
    };
  },
} satisfies AssistantReader;
