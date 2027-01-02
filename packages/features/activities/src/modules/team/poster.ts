import { posterText } from "@jiaoji/web-kit/poster";
import { displayTime } from "../../activity-state";
import type { Adapter } from "../../poster/read";

export const teamPoster: Adapter = {
  host: "team",
  label: "团队海报",
  field: "team_id",
  help: "早期队伍未记录本次入场时，署名前需重新入队。只改队名不能恢复。最后一人退出会解散队伍，请先与队友确认。",
  material(item, id, event, zone) {
    if (item.kind !== "team" || item.data.my_team_id !== id) return;
    const matches = item.data.teams.filter((t) => t.id === id);
    const [team] = matches;
    if (matches.length !== 1 || !team || team.hidden) return;
    const closes = item.config.closes_at;
    const end = event.info.ends_at;
    if (
      !team.recruitment_open ||
      team.remaining <= 0 ||
      (closes && Date.parse(closes) <= Date.now()) ||
      (end && Date.parse(end) <= Date.now())
    )
      throw Error("队伍已满或已停止招募，不能再生成招募海报");
    const name = posterText(team.name);
    if (!name) throw Error("队名含联系方式，请先修改队名再生成海报");
    const gaps = team.gaps.map(posterText).filter(Boolean);
    const vacancies = `还缺 ${team.remaining} 人`;
    return {
      subject: team,
      values: {
        name,
        idea: posterText(team.idea),
        progress: posterText(team.progress),
        recruiting: posterText(team.recruiting),
        headcount: `已经有 ${team.members.length} 人，${vacancies}`,
        vacancies,
        deadline: closes ? "组队截止 " + displayTime(closes, zone) : "入场后可向队长申请",
      },
      lists: { gaps: gaps.map((text) => "缺：" + text) },
      vacancies: gaps.slice(0, team.remaining),
    };
  },
};
