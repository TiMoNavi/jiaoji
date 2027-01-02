import type { ActivityHomeModule, MemberHome, MemberHomeSlot } from "@jiaoji/schema";
import type { HomeData } from "./sources";

type Profile = MemberHome["profile"];
const copy: Record<Profile["state"], Pick<Profile, "action" | "label">> = {
  empty: { label: "去做画像", action: "start" },
  draft: { label: "继续做画像", action: "resume" },
  published: { label: "查看我的画像", action: "page" },
  unavailable: { label: "暂时无法查看画像，请重试", action: "retry" },
};

export function profileFor(data: HomeData): Profile {
  const state = data.profile?.state ?? "unavailable";
  return { title: "我的画像", state, ...copy[state] };
}

export function canFindTeammates(team: ActivityHomeModule | null | undefined, asOf: string) {
  return (
    team?.kind === "team" &&
    team.joined === true &&
    team.can_find_teammates === true &&
    (team.remaining ?? 0) > 0 &&
    (!team.closes_at || Date.parse(team.closes_at) > Date.parse(asOf)) &&
    (team.status === "available" || team.status === "completed")
  );
}

function entry(data: HomeData, slots: MemberHomeSlot[]): MemberHome["recommend"]["via"] {
  if (data.event.ended || data.phase?.id === "after") return "history";
  const via = data.phase?.guide?.via;
  if (via === "talk" && data.assistant?.enabled) return "talk";
  const team = slots.find((slot) => slot.kind === "team")?.activity;
  if (via === "team" && canFindTeammates(team, data.event.as_of)) return "team";
  return "discover";
}

export function recommendFor(
  data: HomeData,
  slots: MemberHomeSlot[],
  profile: Profile,
): MemberHome["recommend"] {
  const via = entry(data, slots);
  const base = { title: "帮我找人" as const, goal: data.phase?.goal ?? "", via, return_to: null };
  switch (profile.action) {
    case "retry":
      return { ...base, state: "unavailable", action: "retry" };
    case "page":
      return { ...base, state: via === "history" ? "history" : "available", action: via };
    default:
      return {
        ...base,
        state: "locked",
        action: profile.action,
        return_to: { event_id: data.event.id, via },
      };
  }
}
