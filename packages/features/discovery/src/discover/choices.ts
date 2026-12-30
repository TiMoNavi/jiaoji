import {
  ACTIVITY_BLOCKS,
  findBlock,
  PhaseGuide,
  Uuid,
  type MemberHomeSlot,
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
export function availableTeams(list: ActivityList, access?: { home: Home; route: Route }): Team[] {
  return list.items.flatMap((board) => {
    if (!board.open || !Uuid.safeParse(board.id).success) return [];
    const definition = findBlock(board.kind);
    if (!definition?.provides.includes("teams")) return [];
    if (access) {
      const match = sourceSlot(access.home, access.route.via, board.id);
      if (!match || match.kind !== board.kind || !activeSource(match)) return [];
      if (match.activity && !canRecruit(match, access.home)) return [];
    }
    const data = board.data;
    if (!("teams" in data) || !("my_team_id" in data)) return [];
    const mine = data.teams.find((item) => item.id === data.my_team_id);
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
  if (home.entrances?.people === false || home.ended || home.recommend.state !== "available")
    return false;
  return home.assistants === undefined
    ? home.recommend.via === "talk"
    : home.assistants?.people === true;
}
export function sourceId(slot: MemberHomeSlot) {
  return (slot.instance_id ?? slot.activity?.activity_id)?.toLowerCase();
}

export function activeSource(slot: MemberHomeSlot) {
  return ["available", "completed"].includes(slot.status);
}

export function availableSource(slot: MemberHomeSlot) {
  if (!activeSource(slot) && slot.status !== "readonly") return false;
  if (!slot.activity) return true;
  return (
    slot.kind === slot.activity.kind &&
    slot.status === slot.activity.status &&
    sourceId(slot) === slot.activity.activity_id.toLowerCase()
  );
}

/** 新首页只认同一实例。旧首页没有编号时仍由活动接口核对本人实际可用的数据。 */
export function sourceSlot(home: Home, kind: string, activity?: string, activeOnly = false) {
  if (home.entrances?.people === false) return;
  const matching = home.slots.filter((slot) => findBlock(slot.kind)?.recommendation.includes(kind));
  const eligible = matching.filter(
    (slot) => availableSource(slot) && (!activeOnly || activeSource(slot)),
  );
  if (!activity) return eligible[0];
  const exact = eligible.find((slot) => sourceId(slot) === activity.toLowerCase());
  if (exact) return exact;
  if (
    !home.secondary &&
    !home.entrances &&
    matching.length === 1 &&
    eligible[0] &&
    !sourceId(eligible[0])
  )
    return eligible[0];
}

export function recruitmentProviders(route: Route) {
  return ACTIVITY_BLOCKS.filter(
    (block) => block.provides.includes("teams") && block.recommendation.includes(route.via),
  );
}

export function recruitingRoute(route: Route) {
  return recruitmentProviders(route).length > 0;
}

function canRecruit(slot: MemberHomeSlot, home: Home) {
  const item = slot.activity;
  return (
    !!item &&
    "can_find_teammates" in item &&
    item.can_find_teammates &&
    item.joined &&
    (item.remaining ?? 0) > 0 &&
    (!item.closes_at || Date.parse(item.closes_at) > Date.parse(home.as_of))
  );
}

export function recruitmentVia(home: Home) {
  if (home.ended || home.entrances?.people === false) return;
  for (const slot of home.slots) {
    const block = findBlock(slot.kind);
    if (!block?.provides.includes("teams") || !availableSource(slot) || !activeSource(slot))
      continue;
    if (!canRecruit(slot, home)) continue;
    for (const name of block.recommendation) {
      const via = PhaseGuide.shape.via.safeParse(name).data;
      if (via && via !== "talk") return via;
    }
  }
}
