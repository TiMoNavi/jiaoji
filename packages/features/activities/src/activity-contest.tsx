"use client";

/** 比赛：评委打分、观众投票、看名次；主办方设赛道、评分项、评委，公布结果。 */
import type { ContestData } from "@jiaoji/schema";
import { useState } from "react";
import { activityAction } from "./activity-api";
import { errorText } from "@jiaoji/api-client";
import { Standings } from "./contest/standings";
import type { Contest } from "./activity-types";

export { ContestSettings } from "./contest/settings";

type ContestProps = {
  eventId: string;
  activity: Contest;
  onChange: () => Promise<unknown>;
};

function useVoting({ eventId, activity, onChange }: ContestProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { data, config } = activity;
  const locked =
    !activity.open || (config.closes_at !== null && Date.parse(config.closes_at) < Date.now());

  async function act(action: string, input: unknown) {
    setBusy(true);
    setError("");
    try {
      await activityAction(eventId, activity.id, action, input);
      await onChange();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, data, config, locked, act };
}

type Voting = ReturnType<typeof useVoting>;

export function ContestBlock(props: ContestProps) {
  const voting = useVoting(props);
  const { error, data, config, locked } = voting;
  const { activity } = props;
  return (
    <div className="act-card">
      <h2>{activity.title}</h2>
      {data.published_at ? (
        <Standings data={data} />
      ) : (
        <>
          <p className="act-hint">
            {data.is_judge && "你是评委。"}
            {config.audience_votes > 0 &&
              `每人 ${config.audience_votes} 票，已投 ${data.my_votes.length} 票。`}
            {locked ? "评审已经结束，等主办方公布。" : "名次由主办方公布。"}
          </p>
          {data.entries.length === 0 && <p>还没有参赛项目。</p>}
          {data.entries.map((entry) => renderEntry(entry, voting))}
        </>
      )}
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </div>
  );
}

type Entry = ContestData["entries"][number];

function renderEntry(entry: Entry, { data, config, locked, busy, act }: Voting) {
  const voted = data.my_votes.includes(entry.id);
  return (
    <section key={entry.id} className="act-team">
      <b>{entry.title}</b>
      <p className="act-hint">
        {entry.by}
        {entry.track && ` · ${entry.track}`}
      </p>
      {!locked && !entry.mine && data.is_judge && (
        <ScoreForm
          criteria={config.criteria}
          saved={data.my_scores[entry.id]}
          busy={busy}
          onSave={(scores) => void act("score", { entry_id: entry.id, scores })}
        />
      )}
      {!locked && !entry.mine && config.audience_votes > 0 && (
        <div className="act-add">
          <button
            type="button"
            className="ev-ghost"
            aria-pressed={voted}
            disabled={busy}
            onClick={() => void act("vote", { entry_id: entry.id, on: !voted })}
          >
            {voted ? "★ 已投，撤回" : "☆ 投一票"}
          </button>
        </div>
      )}
    </section>
  );
}

type ScoreProps = {
  criteria: Contest["config"]["criteria"];
  saved: Record<string, number> | undefined;
  busy: boolean;
  onSave: (scores: Record<string, number>) => void;
};

function ScoreForm({ criteria, saved, busy, onSave }: ScoreProps) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(criteria.map((item) => [item.id, saved?.[item.id]?.toString() ?? ""])),
  );
  const complete = criteria.every((item) => values[item.id]);
  return (
    <form
      className="act-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(Object.fromEntries(criteria.map((item) => [item.id, Number(values[item.id])])));
      }}
    >
      {criteria.map((item) => renderScoreField(item, values, setValues))}
      <div>
        <button type="submit" className="ev-ghost" disabled={busy || !complete}>
          {saved ? "改分" : "打分"}
        </button>
      </div>
    </form>
  );
}

function renderScoreField(
  item: Contest["config"]["criteria"][number],
  values: Record<string, string>,
  setValues: (values: Record<string, string>) => void,
) {
  return (
    <label key={item.id}>
      <span>
        {item.name}（0–{item.max}）
      </span>
      <input
        type="number"
        min={0}
        max={item.max}
        step={1}
        value={values[item.id] ?? ""}
        onChange={(event) => setValues({ ...values, [item.id]: event.target.value })}
      />
    </label>
  );
}
