import { randomUUID } from "node:crypto";
import { ContestConfig, contestScoring, contestSource } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { previous, copyLabel } from "../../copy/labels";
import type { InspectSettings, SetupIssue } from "../../integration";
import { rejectContacts } from "../../text";
import { appointed } from "./appointments";
import { currentBallot, type ContestState } from "./results";

function copyTracks(tracks: string[]) {
  const labels = tracks.map((track, index) => copyLabel(track, "赛道 " + (index + 1)));
  if (new Set(labels).size !== labels.length)
    return tracks.map((_, index) => "赛道 " + (index + 1));
  return labels;
}

export function copySettings(value: unknown): ContestConfig {
  const config = previous(ContestConfig, value);
  return {
    ...(config.source && { source: config.source }),
    ...(config.scoring && { scoring: config.scoring }),
    tracks: copyTracks(config.tracks),
    criteria: config.criteria.map(({ name, max }, index) => ({
      id: randomUUID(),
      name: copyLabel(name, "评分项 " + (index + 1)),
      max,
    })),
    audience_votes: config.audience_votes,
    judges: [],
    closes_at: null,
  };
}

export function setupIssues({ row, admissions }: InspectSettings): SetupIssue[] {
  const issues: SetupIssue[] = [];
  const config = ContestConfig.parse(row.config);
  const source = contestSource(config);
  const method = contestScoring(config);
  if (source === "entries" && !row.links.entries)
    issues.push({ field: "links", action: "请接入项目看板" });
  if (source === "teams" && !row.links.teams)
    issues.push({ field: "links", action: "请选择组队来源" });
  if (source === "manual" && !config.entrants?.length)
    issues.push({ field: "config", action: "请录入参赛名单" });
  const state = row.state as ContestState | undefined;
  const ready =
    state?.published || config.judges.some((id) => !admissions || appointed(id, state, admissions));
  if ((method === "jury" || method === "combined") && !ready) {
    issues.push({ field: "judges", action: "请从本场成员中指定评委" });
  }
  return issues;
}

export function validate(config: ContestConfig, upstream: Record<string, unknown>) {
  const source = contestSource(config);
  if (Object.keys(upstream).some((key) => key !== source)) {
    throw new AppError("validation_failed", "比赛只能连接选定的参赛来源");
  }
  const unique = (values: string[]) => new Set(values).size === values.length;
  if (
    !unique(config.tracks) ||
    !unique(config.judges) ||
    !unique(config.criteria.map((item) => item.id))
  ) {
    throw new AppError("validation_failed", "赛道、评分项和评委都不能重复");
  }
  if (contestScoring(config) === "audience" && !config.audience_votes)
    throw new AppError("validation_failed", "观众投票时请设置每人可投 1 至 10 票");
  for (const entry of config.entrants ?? []) {
    rejectContacts(entry.title, entry.by ?? "");
    if (entry.track && !config.tracks.includes(entry.track))
      throw new AppError("validation_failed", "请为参赛者选择已有赛道");
  }
  rejectContacts(...config.tracks, ...config.criteria.map((item) => item.name));
}

function sameCriteria(before: ContestConfig["criteria"], after: ContestConfig["criteria"]) {
  return (
    before.length === after.length &&
    before.every((item, index) => {
      const next = after[index];
      return item.id === next?.id && item.name === next.name && item.max === next.max;
    })
  );
}

export function marked(state: ContestState) {
  return new Set([
    ...Object.keys(state.manual ?? {}),
    ...Object.values(state.votes).flat(),
    ...Object.values(state.scores).flatMap((given) => Object.keys(given)),
  ]);
}

export const linksLocked = (state: ContestState) =>
  Boolean(state.published || state.criteriaLocked || marked(state).size);

export function checkChange(
  state: ContestState,
  before: ContestConfig,
  after: ContestConfig,
  { admissions }: { admissions: ReadonlyMap<string, string> },
) {
  if (
    linksLocked(state) &&
    (contestSource(before) !== contestSource(after) ||
      contestScoring(before) !== contestScoring(after))
  )
    throw new AppError("conflict", "已有成绩或投票，不能更换参赛来源或计分方式");
  if (
    after.audience_votes < before.audience_votes &&
    Object.keys(state.votes).some(
      (id) => currentBallot(state, admissions, id).length > after.audience_votes,
    )
  )
    throw new AppError("conflict", "已有成员投出的票数超过新上限，请保留原上限或调高票数");
  const hasScores = Object.values(state.scores).some((given) => Object.keys(given).length);
  if ((hasScores || state.criteriaLocked) && !sameCriteria(before.criteria, after.criteria))
    throw new AppError("conflict", "已经有评委打分了，不能再改评分项");
  if (contestSource(after) !== "manual") return;
  const old = new Map(before.entrants?.map((item) => [item.id, item]));
  const current = new Map(after.entrants?.map((item) => [item.id, item]));
  for (const id of marked(state)) {
    const prior = old.get(id);
    const next = current.get(id);
    if (prior?.title !== next?.title || prior?.by !== next?.by)
      throw new AppError("conflict", "已有票分的参赛者不能替换或删除");
  }
}
