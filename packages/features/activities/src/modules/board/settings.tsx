import type { Board, Run } from "../../activity-types";
import { useCommand } from "../../manage/commands";
import { patchActivity } from "../../manage/network";

import type { ActivityView } from "@jiaoji/schema";
import { boardMode, changeBoardMode } from "./state";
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
                  void act("remove", { entry_id: entry.id, expected_updated_at: entry.updated_at });
              }}
            >
              删除
            </button>
          </li>
        ))}
        {!entries.length && <li>目前没有可见作品。</li>}
      </ul>
    </>
  );
}

function TeamOptions({ teams }: Pick<BoardProps, "teams">) {
  return teams.map((team, index) => {
    const name =
      team.title + (teams.length > 1 ? " " + (index + 1) : "") + (team.open ? "" : " · 已关闭");
    return (
      <optgroup label={name} key={team.id}>
        <option value={"team:" + team.id}>仅队伍（{name}）</option>
        <option value={"either:" + team.id}>个人或组队都行（{name}）</option>
      </optgroup>
    );
  });
}

function SubmitBy({ activity, eventId, run, busy, teams }: BoardProps) {
  const locked = activity.data.submissions_locked || activity.data.entries.length > 0;
  const by = (value: string) =>
    run(() => patchActivity(eventId, activity, changeBoardMode(activity, value)));
  return (
    <>
      <label>
        提交方式
        <select
          value={boardMode(activity)}
          disabled={busy || locked}
          onChange={(event) => void by(event.target.value)}
        >
          <option value="">仅个人</option>
          <TeamOptions teams={teams} />
        </select>
      </label>
      {activity.config.allow_solo && (
        <p className="act-hint">未组队时可交个人作品，入队后可另交团队作品。个人作品仍归本人。</p>
      )}
      <p className="act-hint">
        {locked
          ? "已有作品，不能再更改提交方式。已离场成员的作品也算交件记录。"
          : "没有交件记录时可更改，选择后立即生效。已离场成员的作品也算交件记录。"}
      </p>
    </>
  );
}
