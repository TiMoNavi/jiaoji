import type { EventMember } from "@jiaoji/schema";
import { useEffect, useState, type ReactNode } from "react";
import { activityAction, newId } from "../activity-api";
import { api, errorText } from "@jiaoji/api-client";
import type { Contest, Board, Run } from "../activity-types";
import { Standings } from "./standings";

type SettingsProps = {
  eventId: string;
  activity: Contest;
  boards: Board[];
  run: Run;
  busy: boolean;
  /** 截止时间输入框，和别的模块用同一个 */
  children: (save: (closes_at: string | null) => void) => ReactNode;
};

function contestActions({ activity, eventId, run }: SettingsProps) {
  const { config } = activity;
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
  return { patch, save, act };
}

function useContestSettings(props: SettingsProps) {
  const { eventId, activity } = props;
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

  const actions = contestActions(props);

  function loadPeople() {
    api<{ items: EventMember[] }>(`/events/${eventId}/members`).then(
      (list) => setPeople(list.items.filter((member) => member.state === "active")),
      (reason) => setFailure(errorText(reason)),
    );
  }

  return {
    props,
    config,
    data,
    people,
    criteria,
    setCriteria,
    tracks,
    setTracks,
    failure,
    ...actions,
    loadPeople,
  };
}

type Settings = ReturnType<typeof useContestSettings>;

export function ContestSettings(props: SettingsProps) {
  const settings = useContestSettings(props);
  const { config, data, criteria, failure } = settings;
  const { children } = props;
  return (
    <>
      <div className="act-form">
        {renderBoardSelector(settings)}
        {renderVoteCount(settings)}
        {children((closes_at) => void settings.save({ closes_at }))}
        {renderTracks(settings)}
      </div>
      {criteria.map((item, index) => renderCriterion(item, index, settings))}
      {renderCriteriaActions(settings)}
      <b>评委（{config.judges.length} 人）</b>
      {renderJudges(settings)}
      {config.tracks.length > 0 && !data.published_at && renderAssignments(settings)}
      <b>{data.published_at ? "已公布的名次" : "实时汇总（只有你能看到）"}</b>
      <Standings data={data} />
      {renderPublication(settings)}
      {failure && (
        <p role="alert" className="ev-error">
          {failure}
        </p>
      )}
    </>
  );
}

function renderBoardSelector({ props: { boards, activity, busy }, patch }: Settings) {
  return (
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
  );
}

function renderVoteCount({ props: { busy }, config, save }: Settings) {
  return (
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
  );
}

function renderTracks({ tracks, setTracks }: Settings) {
  return (
    <label className="act-link">
      <span>赛道（用顿号分开，不分就留空）</span>
      <input value={tracks} onChange={(event) => setTracks(event.target.value)} />
    </label>
  );
}

type Criterion = Contest["config"]["criteria"][number];

function renderCriterion(item: Criterion, index: number, { criteria, setCriteria }: Settings) {
  function update(change: Partial<Criterion>) {
    setCriteria(
      criteria.map((criterion) =>
        criterion.id === item.id ? { ...criterion, ...change } : criterion,
      ),
    );
  }
  return (
    <div key={item.id} className="act-add">
      <input
        aria-label={`评分项 ${index + 1} 名称`}
        value={item.name}
        maxLength={20}
        onChange={(event) => update({ name: event.target.value })}
      />
      <input
        aria-label={`评分项 ${index + 1} 满分`}
        type="number"
        min={1}
        max={100}
        value={item.max}
        onChange={(event) => update({ max: Number(event.target.value) })}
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
  );
}

function trackNames(tracks: string) {
  return tracks
    .split(/[、,，]/)
    .map((track) => track.trim())
    .filter(Boolean);
}

function renderCriteriaActions({
  criteria,
  setCriteria,
  config,
  props: { busy },
  save,
  tracks,
}: Settings) {
  const changed =
    JSON.stringify(criteria) !== JSON.stringify(config.criteria) ||
    tracks !== config.tracks.join("、");
  return (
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
              tracks: trackNames(tracks),
            })
          }
        >
          保存评分项和赛道
        </button>
      )}
    </div>
  );
}

function renderJudges({ people, props: { busy }, config, save, loadPeople }: Settings) {
  return people ? (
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
  );
}

function renderAssignments({ data, config, props: { busy }, act }: Settings) {
  return (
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
  );
}

function renderPublication({ data, props: { busy }, act }: Settings) {
  return (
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
  );
}
