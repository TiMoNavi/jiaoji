import { api } from "@jiaoji/api-client";
import { activityAction } from "../activity-api";
import type { Board, Team, Run } from "../activity-types";
import { Deadline } from "./time";

type TeamProps = {
  eventId: string;
  activity: Team;
  run: Run;
  busy: boolean;
};

export function TeamSettings(props: TeamProps) {
  const { activity, eventId, run } = props;
  const save = (config: Team["config"]) =>
    run(() =>
      api(`/events/${eventId}/activities/${activity.id}`, "PATCH", {
        version: activity.version,
        config,
      }),
    );
  return (
    <>
      {renderTeamForm(props, save)}
      {renderTeams(props)}
    </>
  );
}

function renderTeamForm(
  { activity, busy }: TeamProps,
  save: (config: Team["config"]) => Promise<boolean>,
) {
  return (
    <div className="act-form">
      <label className="act-link">
        <span>每队最多几人</span>
        <input
          key={activity.config.max_size}
          type="number"
          min={2}
          max={50}
          disabled={busy}
          defaultValue={activity.config.max_size}
          onBlur={(event) => {
            const max_size = Number(event.target.value);
            if (max_size !== activity.config.max_size) {
              void save({ ...activity.config, max_size });
            }
          }}
        />
      </label>
      <Deadline
        value={activity.config.closes_at}
        busy={busy}
        onSave={(closes_at) => void save({ ...activity.config, closes_at })}
      />
    </div>
  );
}

function renderTeams({ activity, busy, run, eventId }: TeamProps) {
  return (
    <ul className="act-rows">
      {activity.data.teams.map((team) => (
        <li key={team.id}>
          <span>
            {team.name}
            <small>（{team.members.map((m) => m.display_name).join("、")}）</small>
          </span>
          <button
            type="button"
            className="ap-link"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`解散“${team.name}”？`)) {
                void run(() =>
                  activityAction(eventId, activity.id, "disband", { team_id: team.id }),
                );
              }
            }}
          >
            解散
          </button>
        </li>
      ))}
      {activity.data.teams.length === 0 && <li>还没有队伍。</li>}
    </ul>
  );
}

type BoardProps = {
  eventId: string;
  activity: Board;
  teams: Team[];
  run: Run;
  busy: boolean;
};

export function BoardSettings(props: BoardProps) {
  const { activity, eventId, run } = props;
  const save = (change: Record<string, unknown>) =>
    run(() =>
      api(`/events/${eventId}/activities/${activity.id}`, "PATCH", {
        version: activity.version,
        ...change,
      }),
    );
  return (
    <>
      {renderBoardForm(props, save)}
      {renderEntries(props)}
    </>
  );
}

function renderBoardForm(
  { activity, teams, busy }: BoardProps,
  save: (change: Record<string, unknown>) => Promise<boolean>,
) {
  return (
    <div className="act-form">
      <label className="act-link">
        <span>提交单位</span>
        <select
          value={activity.links.teams ?? ""}
          disabled={busy || activity.data.entries.length > 0}
          onChange={(event) =>
            void save({ links: event.target.value ? { teams: event.target.value } : {} })
          }
        >
          <option value="">个人</option>
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              队伍（{team.title}）
            </option>
          ))}
        </select>
      </label>
      <Deadline
        value={activity.config.closes_at}
        busy={busy}
        onSave={(closes_at) => void save({ config: { closes_at } })}
      />
    </div>
  );
}

function renderEntries({ activity, busy, run, eventId }: BoardProps) {
  return (
    <ul className="act-rows">
      {activity.data.entries.map((entry) => (
        <li key={entry.id}>
          <span>
            {entry.title}
            <small>（{entry.by}）</small>
          </span>
          <button
            type="button"
            className="ap-link"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`删掉“${entry.title}”？`)) {
                void run(() =>
                  activityAction(eventId, activity.id, "remove", { entry_id: entry.id }),
                );
              }
            }}
          >
            删除
          </button>
        </li>
      ))}
      {activity.data.entries.length === 0 && <li>还没有项目。</li>}
    </ul>
  );
}
