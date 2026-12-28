import {
  Uuid,
  type ActivityList,
  type DiscoveryPerson,
  type EventNeed,
  type MemberHome,
} from "@jiaoji/schema";
import type { Route } from "./route";

export function cardTitle(kind: DiscoveryPerson["kind"]) {
  return {
    member: "同场成员",
    mutual: "你们互补在哪",
    help: "能帮你什么",
    interest: "你们的共同兴趣",
    review: "曾经看过",
  }[kind];
}
export const directions = (needs: EventNeed[]) => [
  { value: "", label: "综合推荐" },
  { value: "interest", label: "共同兴趣" },
  ...needs.map((item) => ({ value: item.id, label: item.text })),
];

export interface Team {
  activity: string;
  team: string;
  name: string;
  gaps: string[];
  remaining: number;
}

// 活动接口还可能带有报名、队员和申请信息。进入找人模块时仅留下本队的招募条件。
export function availableTeams(list: ActivityList): Team[] {
  return list.items.flatMap((board) => {
    if (board.kind !== "team" || !board.open || !Uuid.safeParse(board.id).success) return [];
    const mine = board.data.teams.find((item) => item.id === board.data.my_team_id);
    if (
      !mine ||
      mine.hidden ||
      !mine.recruitment_open ||
      !mine.gaps.length ||
      mine.remaining <= 0 ||
      !Uuid.safeParse(mine.id).success
    )
      return [];
    return [
      {
        activity: board.id,
        team: mine.id,
        name: mine.name,
        gaps: mine.gaps,
        remaining: mine.remaining,
      },
    ];
  });
}
export function chooseTeam(route: Route, teams: Team[]) {
  if (!route.team && !route.activity) return teams.length === 1 ? teams[0] : undefined;
  const team = teams.find((item) => item.team === route.team && item.activity === route.activity);
  return team && (route.gap === undefined || team.gaps[route.gap]) ? team : undefined;
}

export type Home = MemberHome & { assistants?: { people: boolean; activity: boolean } | null };
export function canTalk(home: Home) {
  if (home.ended || home.recommend.state !== "available") return false;
  return home.assistants === undefined
    ? home.recommend.via === "talk"
    : home.assistants?.people === true;
}
export function canRecruit(home: Home) {
  return (
    !home.ended &&
    home.slots.some(
      (slot) =>
        slot.kind === "team" &&
        slot.activity?.kind === "team" &&
        slot.activity.can_find_teammates &&
        ["completed", "available"].includes(slot.status),
    )
  );
}
