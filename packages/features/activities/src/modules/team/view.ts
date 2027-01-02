import type { Display } from "../../module-view";
import type { Team } from "../../activity-types";

export default {
  brief: (item) => {
    const teams = item.data.teams.filter((team) => !team.hidden);
    return (
      teams.length +
      " 支队伍 · " +
      teams.reduce((n, team) => n + team.members.length, 0) +
      " 人入队"
    );
  },
  exit(item) {
    const hidden = item.data.teams.find((t) => t.id === item.data.my_team_id && t.hidden);
    if (hidden)
      return {
        ...item,
        open: false,
        title: "已撤下的招募",
        data: { ...item.data, teams: [hidden], applied: [] },
      };
  },
  notice: {
    address: "target",
    unavailable: "原申请已处理、已撤回或暂不可见，请返回活动主页查看最新进展。",
    matches(item, { target_id: id, version, kind }, active) {
      const { teams, my_team_id } = item.data;
      if (kind === "team_request" && version === 1 && active) {
        return teams.some(
          (team) =>
            !team.hidden &&
            team.id === my_team_id &&
            team.applicants?.some((applicant) => applicant.application_id === id),
        );
      }
      return (
        kind === "team_result" &&
        version === 2 &&
        teams.some(
          (team) =>
            !team.hidden &&
            team.my_application?.id === id &&
            (team.my_application.status === "accepted" ||
              team.my_application.status === "rejected"),
        )
      );
    },
  },
} satisfies Display<Team>;
