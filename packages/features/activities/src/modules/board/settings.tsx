import type { Board, Run } from "../../activity-types";
import { useCommand } from "../../manage/commands";
import { patchActivity } from "../../manage/network";

import type { ActivityView } from "@jiaoji/schema";
type BoardProps = {
  eventId: string;
  activity: Board;
  teams: ActivityView[];
  busy: boolean;
  run: Run;
};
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
          {teams.map((team, index) => (
            <option key={team.id} value={team.id}>
              队伍（{team.title}
              {teams.length > 1 && " " + (index + 1)}）{!team.open && " · 已关闭"}
            </option>
          ))}
        </select>
      </label>
      {entries.length > 0 && <p className="act-hint">已有项目，不能再更换提交单位。</p>}
    </>
  );
}
