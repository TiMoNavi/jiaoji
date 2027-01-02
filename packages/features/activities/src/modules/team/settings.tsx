import { useState } from "react";
import type { Team, Run } from "../../activity-types";
import { useCommand } from "../../manage/commands";
import { patchActivity } from "../../manage/network";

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
