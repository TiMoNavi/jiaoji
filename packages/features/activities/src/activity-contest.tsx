"use client";

/** 比赛：评委打分、观众投票、看名次；主办方设赛道、评分项、评委，公布结果。 */
import type { ActivityView, ContestData, EventMember } from "@jiaoji/schema";
import { useEffect, useState, type ReactNode } from "react";
import { activityAction, newId } from "./activity-api";
import { api, errorText } from "@jiaoji/api-client";

type Contest = Extract<ActivityView, { kind: "contest" }>;
type Board = Extract<ActivityView, { kind: "board" }>;
type Run = (task: () => Promise<unknown>) => Promise<boolean>;

function Standings({ data }: { data: ContestData }) {
  const results = data.results ?? [];
  const tracks = [...new Set(results.map((row) => row.track))];
  return tracks.map((track) => (
    <div key={track}>
      {track && <h3>{track}</h3>}
      <ol className="act-rows">
        {results
          .filter((row) => row.track === track)
          .map((row) => (
            <li key={row.entry_id}>
              <span>
                <b>{row.rank ? `第 ${row.rank} 名` : "未评分"}</b> {row.title}
                <small>（{row.by}）</small>
              </span>
              <span className="act-hint">
                {row.score !== null && `${row.score} 分 · ${row.judged_by} 位评委`}
                {row.votes > 0 && ` · ${row.votes} 票`}
              </span>
            </li>
          ))}
      </ol>
    </div>
  ));
}

export function ContestBlock({
  eventId,
  activity,
  onChange,
}: {
  eventId: string;
  activity: Contest;
  onChange: () => Promise<unknown>;
}) {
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
          {data.entries.map((entry) => {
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
          })}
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

function ScoreForm({
  criteria,
  saved,
  busy,
  onSave,
}: {
  criteria: Contest["config"]["criteria"];
  saved: Record<string, number> | undefined;
  busy: boolean;
  onSave: (scores: Record<string, number>) => void;
}) {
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
      {criteria.map((item) => (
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
      ))}
      <div>
        <button type="submit" className="ev-ghost" disabled={busy || !complete}>
          {saved ? "改分" : "打分"}
        </button>
      </div>
    </form>
  );
}

export function ContestSettings({
  eventId,
  activity,
  boards,
  run,
  busy,
  children,
}: {
  eventId: string;
  activity: Contest;
  boards: Board[];
  run: Run;
  busy: boolean;
  /** 截止时间输入框，和别的模块用同一个 */
  children: (save: (closes_at: string | null) => void) => ReactNode;
}) {
  const { config, data } = activity;
  const [people, setPeople] = useState<EventMember[] | null>(null);
  const [criteria, setCriteria] = useState(config.criteria);
  const [tracks, setTracks] = useState(config.tracks.join("、"));
  const [failure, setFailure] = useState("");

  // 别处改过配置后，表单跟着换
  useEffect(() => {
    setCriteria(config.criteria);
    setTracks(config.tracks.join("、"));
  }, [JSON.stringify([config.criteria, config.tracks])]);

  const patch = (change: Record<string, unknown>) =>
    run(() =>
      api(`/events/${eventId}/activities/${activity.id}`, "PATCH", {
        version: activity.version,
        ...change,
      }),
    );
  const save = (change: Partial<Contest["config"]>) => patch({ config: { ...config, ...change } });
  const act = (action: string, input: unknown) =>
    run(() => activityAction(eventId, activity.id, action, input));

  function loadPeople() {
    api<{ items: EventMember[] }>(`/events/${eventId}/members`).then(
      (list) => setPeople(list.items.filter((member) => member.state === "active")),
      (reason) => setFailure(errorText(reason)),
    );
  }

  const changed =
    JSON.stringify(criteria) !== JSON.stringify(config.criteria) ||
    tracks !== config.tracks.join("、");

  return (
    <>
      <div className="act-form">
        <label className="act-link">
          <span>评审对象</span>
          <select
            value={activity.links.entries ?? ""}
            disabled={busy}
            onChange={(event) =>
              void patch({ links: event.target.value ? { entries: event.target.value } : {} })
            }
          >
            <option value="">还没选</option>
            {boards.map((board) => (
              <option key={board.id} value={board.id}>
                {board.title}里的项目
              </option>
            ))}
          </select>
        </label>
        <label className="act-link">
          <span>每人几张观众票（0 为不开）</span>
          <input
            key={config.audience_votes}
            type="number"
            min={0}
            max={10}
            disabled={busy}
            defaultValue={config.audience_votes}
            onBlur={(event) => {
              const audience_votes = Number(event.target.value);
              if (audience_votes !== config.audience_votes) void save({ audience_votes });
            }}
          />
        </label>
        {children((closes_at) => void save({ closes_at }))}
        <label className="act-link">
          <span>赛道（用顿号分开，不分就留空）</span>
          <input value={tracks} onChange={(event) => setTracks(event.target.value)} />
        </label>
      </div>

      {criteria.map((item, index) => (
        <div key={item.id} className="act-add">
          <input
            aria-label={`评分项 ${index + 1} 名称`}
            value={item.name}
            maxLength={20}
            onChange={(event) =>
              setCriteria(
                criteria.map((c) => (c.id === item.id ? { ...c, name: event.target.value } : c)),
              )
            }
          />
          <input
            aria-label={`评分项 ${index + 1} 满分`}
            type="number"
            min={1}
            max={100}
            value={item.max}
            onChange={(event) =>
              setCriteria(
                criteria.map((c) =>
                  c.id === item.id ? { ...c, max: Number(event.target.value) } : c,
                ),
              )
            }
          />
          {criteria.length > 1 && (
            <button
              type="button"
              className="ap-link"
              onClick={() => setCriteria(criteria.filter((c) => c.id !== item.id))}
            >
              删
            </button>
          )}
        </div>
      ))}
      <div className="act-add">
        <button
          type="button"
          className="ap-link"
          disabled={criteria.length >= 8}
          onClick={() => setCriteria([...criteria, { id: newId(), name: "", max: 10 }])}
        >
          ＋ 评分项
        </button>
        {changed && (
          <button
            type="button"
            className="ev-primary"
            disabled={busy}
            onClick={() =>
              void save({
                criteria,
                tracks: tracks
                  .split(/[、,，]/)
                  .map((track) => track.trim())
                  .filter(Boolean),
              })
            }
          >
            保存评分项和赛道
          </button>
        )}
      </div>

      <b>评委（{config.judges.length} 人）</b>
      {people ? (
        <ul className="act-rows">
          {people.map((person) => (
            <li key={person.user_id}>
              <label>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={config.judges.includes(person.user_id)}
                  onChange={(event) =>
                    void save({
                      judges: event.target.checked
                        ? [...config.judges, person.user_id]
                        : config.judges.filter((id) => id !== person.user_id),
                    })
                  }
                />{" "}
                {person.display_name}
                {person.role === "organizer" && "（主办方）"}
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <div className="act-add">
          <button type="button" className="ev-ghost" onClick={loadPeople}>
            选评委
          </button>
        </div>
      )}

      {config.tracks.length > 0 && !data.published_at && (
        <ul className="act-rows">
          {data.entries.map((entry) => (
            <li key={entry.id}>
              <span>{entry.title}</span>
              <select
                aria-label={`${entry.title}的赛道`}
                value={entry.track}
                disabled={busy}
                onChange={(event) =>
                  void act("assign", { entry_id: entry.id, track: event.target.value })
                }
              >
                <option value="">未分赛道</option>
                {config.tracks.map((track) => (
                  <option key={track} value={track}>
                    {track}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
      )}

      <b>{data.published_at ? "已公布的名次" : "实时汇总（只有你能看到）"}</b>
      <Standings data={data} />
      <div className="act-add">
        {data.published_at ? (
          <button
            type="button"
            className="ev-ghost"
            disabled={busy}
            onClick={() => {
              if (window.confirm("撤回公布？成员会暂时看不到名次。")) void act("unpublish", {});
            }}
          >
            撤回公布
          </button>
        ) : (
          <button
            type="button"
            className="ev-primary"
            disabled={busy || data.entries.length === 0}
            onClick={() => {
              if (window.confirm("公布名次？本场所有人都能看到。")) void act("publish", {});
            }}
          >
            公布名次
          </button>
        )}
      </div>
      {failure && (
        <p role="alert" className="ev-error">
          {failure}
        </p>
      )}
    </>
  );
}
