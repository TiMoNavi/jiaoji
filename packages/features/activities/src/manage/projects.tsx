import { useState } from "react";
import type { Board, Team, Run } from "../activity-types";
import { useCommand } from "./commands";
import { patchActivity } from "./network";

type TeamProps = {
  eventId: string;
  activity: Team;
  run: Run;
  busy: boolean;
};

export function TeamSettings(props: TeamProps) {
  const { activity, eventId, run, busy } = props;
  const act = useCommand(eventId, activity.id, run);
  return (
    <>
      <TeamForm {...props} key={activity.config.max_size} />
      <ul className="act-rows">
        {activity.data.teams.map((team) => (
          <li key={team.id}>
            <span>
              {team.hidden ? "已撤下的招募" : team.name}
              <small>{team.members.map((m) => m.display_name).join("、")}</small>
            </span>
            <button
              type="button"
              className="ap-link ec-danger"
              disabled={busy}
              onClick={() => {
                if (window.confirm("要解散这支队伍吗？")) void act("disband", { team_id: team.id });
              }}
            >
              解散
            </button>
          </li>
        ))}
        {!activity.data.teams.length && <li>还没有队伍。</li>}
      </ul>
    </>
  );
}

function TeamForm({ eventId, activity, busy, run }: TeamProps) {
  const [size, setSize] = useState(String(activity.config.max_size));
  function save() {
    const config = { ...activity.config, max_size: Number(size) };
    void run(() => patchActivity(eventId, activity, { config }));
  }
  return (
    <form
      className="act-add"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label>
        每队最多几人
        <input
          type="number"
          min={2}
          max={50}
          required
          disabled={busy}
          value={size}
          onChange={(e) => setSize(e.target.value)}
        />
      </label>
      <button
        type="submit"
        disabled={busy || Number(size) === activity.config.max_size}
        className="ev-ghost"
      >
        保存人数
      </button>
    </form>
  );
}

type BoardProps = Omit<TeamProps, "activity"> & { activity: Board; teams: Team[] };

export function BoardSettings(props: BoardProps) {
  const { eventId, activity, run, busy } = props;
  const act = useCommand(eventId, activity.id, run);
  const entries = activity.data.entries;
  return (
    <>
      <SubmitBy {...props} />
      <ul className="act-rows">
        {entries.map((entry) => (
          <li key={entry.id}>
            <span>
              {entry.title}
              <small>{entry.by}</small>
            </span>
            <button
              type="button"
              className="ap-link ec-danger"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`删除“${entry.title}”？`))
                  void act("remove", { entry_id: entry.id });
              }}
            >
              删除
            </button>
          </li>
        ))}
        {!entries.length && <li>还没有项目。</li>}
      </ul>
    </>
  );
}

function SubmitBy({ activity, eventId, run, busy, teams }: BoardProps) {
  const by = (id: string) =>
    run(() => patchActivity(eventId, activity, { links: id ? { teams: id } : {} }));
  const entries = activity.data.entries;
  return (
    <>
      <label>
        提交单位
        <select
          value={activity.links.teams ?? ""}
          disabled={busy || entries.length > 0}
          onChange={(event) => void by(event.target.value)}
        >
          <option value="">个人</option>
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              队伍（{team.title}）{!team.open && " · 已关闭"}
            </option>
          ))}
        </select>
      </label>
      {entries.length > 0 && <p className="act-hint">已有项目，不能再更换提交单位。</p>}
    </>
  );
}
