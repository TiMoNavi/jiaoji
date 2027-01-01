"use client";
import { CloudState } from "@jiaoji/web-kit/sky";
import { useState } from "react";
import {
  contestScoring,
  contestSource,
  type ContestEntry,
  type ContestCriterion,
} from "@jiaoji/schema";
import type { Contest, BlockProps } from "../../activity-types";
import { stageOf } from "../../activity-state";
import {
  linkedBoard,
  voteState,
  scoreValues,
  contestVisible,
  usesJury,
  usesAudience,
} from "./state";
import { Ceremony } from "./ceremony";
import { Heading, Management } from "../../activity-controls";
import { useAct } from "../../teams/actions";
import { EntryFiles, FilesNotice, useEntryFiles } from "../../activity-files";
import { ProjectDetails } from "../../teams/project-details";

function useContest(props: BlockProps<Contest>) {
  const { eventId, activity, onChange, ended, items } = props;
  const { config, data } = activity;
  const actions = useAct(eventId, activity.id, onChange);
  const phase = stageOf(activity, ended);
  const board = linkedBoard(activity, items);
  const ready = contestVisible(activity, items);
  const published = ready && !!data.published_at;
  const list = useEntryFiles(
    eventId,
    ready && !published ? board?.id : undefined,
    board?.data.entries,
  );
  const remaining = Math.max(0, config.audience_votes - data.my_votes.length);
  const judge = usesJury(config) && data.is_judge && phase === "active" && ready && !published;
  const voting =
    usesAudience(config) &&
    config.audience_votes > 0 &&
    phase === "active" &&
    !ended &&
    ready &&
    !published;
  const eligible = data.entries.filter((row) => !row.mine);
  const scored = eligible.filter((row) => data.my_scores[row.id]);
  return {
    props,
    ...actions,
    phase,
    board,
    ready,
    published,
    list,
    judge,
    voting,
    remaining,
    eligible,
    scored,
  };
}
type State = ReturnType<typeof useContest>;
function contestHint(state: State) {
  const {
    props: { activity, ended },
    phase,
    ready,
    judge,
    voting,
    remaining,
  } = state;
  if (phase === "closed") return "比赛已关闭，请联系主办方。";
  if (state.published) return "本场名次已经公布。";
  if (phase === "upcoming") return "比赛还没有开放，开放后再来查看。";
  if (phase !== "active") return "评审已截止，等待主办方公布名次。";
  if (!ready) return "参赛名单尚未开放，请稍后再试或联系主办方。";
  if (!activity.data.entries.length) return "参赛名单由主办方设置，开放后可在这里查看。";
  if (contestScoring(activity.config) === "manual") return "由主办方录入成绩，公布后可查看。";
  const text = [];
  if (judge) text.push(`评委 · 已评 ${state.scored.length} / ${state.eligible.length} 项`);
  if (voting) text.push(`已投 ${activity.data.my_votes.length} 票，还可投 ${remaining} 票`);
  if (ended) text.push(judge ? "活动已结束，评委仍可在比赛截止前打分" : "活动已结束，投票已关闭");
  return text.join("。") || "本场由评委打分，名次由主办方公布。";
}

export function ContestBlock(props: BlockProps<Contest>) {
  const state = useContest(props);
  const { alert, published, ready } = state;
  const { data } = props.activity;
  const ceremony =
    published && !!data.results?.length && Number.isFinite(Date.parse(data.published_at ?? ""));
  return (
    <>
      {ceremony ? (
        <Ceremony {...props} />
      ) : (
        <Heading
          {...props}
          summary={contestHint(state)}
          status={published ? "名次已公布" : undefined}
        />
      )}
      {props.organizer && (
        <Management eventId={props.eventId} activityId={props.activity.id}>
          {published ? "管理比赛" : "预览并公布名次"}
        </Management>
      )}
      {alert}
      {published && !ceremony && <CloudState className="ac-empty">暂无名次。</CloudState>}
      {!published && ready && <Entrants state={state} />}
    </>
  );
}
function Entrants({ state }: { state: State }) {
  const { props, list } = state;
  const { data } = props.activity;
  return (
    <>
      <FilesNotice list={list} />
      {!data.entries.length && (
        <CloudState className="ac-empty">
          {contestSource(props.activity.config) === "members"
            ? "当前没有可查看的参赛者，请联系主办方。"
            : "还没有参赛项。"}
        </CloudState>
      )}
      {!!data.entries.length && state.voting && !state.remaining && (
        <p className="ac-warning">票已用完。可先撤回已投的票，再投给其他参赛者。</p>
      )}
      <div className="ac-cards">
        {data.entries.map((entry) => (
          <ContestProject
            key={JSON.stringify([props.activity.id, entry.id, entry.title, entry.by])}
            entry={entry}
            state={state}
          />
        ))}
      </div>
    </>
  );
}
type ProjectProps = { entry: ContestEntry; state: State };

function ContestProject({ entry, state }: ProjectProps) {
  const { board, list, judge } = state;
  const { activity, timeZone } = state.props;
  const project = board?.data.entries.find((row) => row.id === entry.id);
  const scored = activity.data.my_scores[entry.id];
  return (
    <article className="ac-card" data-mine={entry.mine} data-ac-target={entry.id} tabIndex={-1}>
      <div className="ac-title">
        <h3>{entry.title}</h3>
        {entry.track && <span className="ac-badge">{entry.track}</span>}
      </div>
      {entry.by && <p className="ac-meta">{entry.by}</p>}
      {project && <ProjectDetails entry={project} />}
      {project && (
        <EntryFiles entryId={entry.id} list={list} timeZone={timeZone} canUpload={false} />
      )}
      {entry.mine ? (
        <p className="ac-muted">
          {judge || state.voting ? "你参与了这一项，不能给自己打分或投票。" : "你参与了这一项。"}
        </p>
      ) : (
        <>
          {judge ? (
            <ScoreForm
              key={JSON.stringify([activity.config.criteria, scored])}
              entry={entry}
              state={state}
            />
          ) : (
            scored && <p>我的评分 · {total(scored)} 分</p>
          )}
          <Vote entry={entry} state={state} />
        </>
      )}
    </article>
  );
}

function Vote({ state, entry }: ProjectProps) {
  const {
    props: { activity, ended },
    busy,
    act,
    voting,
  } = state;
  const { voted, enabled } = voteState(activity, entry, ended);
  if (!voting) return voted ? <span className="ac-badge">已投票</span> : null;
  return (
    <button
      type="button"
      className="ac-secondary"
      aria-pressed={voted}
      disabled={busy || !enabled}
      onClick={() =>
        void act("vote", { entry_id: entry.id, on: !voted }, voted ? "已撤回投票" : "投票成功")
      }
    >
      {voted ? "已投，撤回" : enabled ? "投一票" : "票已用完"}
    </button>
  );
}
const total = (values: Record<string, number>) =>
  Object.values(values).reduce((sum, n) => sum + n, 0);
function ScoreForm({ entry, state }: ProjectProps) {
  const { busy, act } = state;
  const { activity } = state.props;
  const { criteria } = activity.config;
  const saved = activity.data.my_scores[entry.id];
  const [values, change] = useState<Record<string, string>>(() =>
    Object.fromEntries(criteria.map((item) => [item.id, saved?.[item.id]?.toString() ?? ""])),
  );
  const scores = scoreValues(criteria, values);
  const unchanged = scores && saved && criteria.every((item) => scores[item.id] === saved[item.id]);
  return (
    <form
      className="ac-score"
      aria-label={entry.title + "评分"}
      onSubmit={(e) => {
        e.preventDefault();
        if (scores && !unchanged)
          void act("score", { entry_id: entry.id, scores }, "已保存评分，名次公布前不会公开");
      }}
    >
      <h4>{saved ? "已评分 · " + total(saved) + " 分" : "评委打分"}</h4>
      {criteria.map((item) => (
        <Criterion
          key={item.id}
          criterion={item}
          value={values[item.id] ?? ""}
          change={(value) => change((current) => ({ ...current, [item.id]: value }))}
        />
      ))}
      <div className="ac-actions">
        <button type="submit" className="ac-primary" disabled={busy || !scores || !!unchanged}>
          {saved ? "修改评分" : "提交评分"}
        </button>
        <span className="ac-muted">
          {scores ? `合计 ${total(scores)} 分` : "每项都要填，限整数"}
        </span>
      </div>
    </form>
  );
}

function Criterion({
  criterion,
  value,
  change,
}: {
  criterion: ContestCriterion;
  value: string;
  change: (value: string) => void;
}) {
  const invalid = value !== "" && !scoreValues([criterion], { [criterion.id]: value });
  return (
    <label className="ac-criterion">
      <span>{criterion.name}</span>
      <input
        type="number"
        inputMode="numeric"
        min="0"
        max={criterion.max}
        required
        step="1"
        aria-invalid={invalid}
        placeholder="分数"
        value={value}
        onChange={(e) => change(e.target.value)}
      />
      <small>/ {criterion.max}</small>
      {invalid && (
        <span className="ac-error" role="alert">
          请填 0 到 {criterion.max} 的整数。
        </span>
      )}
    </label>
  );
}
