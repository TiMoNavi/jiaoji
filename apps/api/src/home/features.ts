import type { HomeSlot } from "./entry";
import type { MemberHome } from "@jiaoji/schema";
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

function entry(data: HomeData, slots: HomeSlot[]): MemberHome["recommend"]["via"] {
  if (data.event.ended || data.phase?.period === "after") return "history";
  const via = data.phase?.guide?.via;
  if (via === "talk" && data.assistant?.enabled) return "talk";
  if (via && slots.some((slot) => slot.state.via === via)) return via;
  return "discover";
}

export function recommendFor(
  data: HomeData,
  slots: HomeSlot[],
  profile: Profile,
): MemberHome["recommend"] {
  const via = entry(data, slots);
  const base = { title: "帮我找人" as const, goal: data.phase?.goal ?? "", via, return_to: null };
  if (data.event.settings.entrances?.people === false)
    return { ...base, goal: "", via: "discover", state: "unavailable", action: "retry" };
  switch (profile.action) {
    case "retry":
      return { ...base, state: "unavailable", action: "retry" };
    case "page":
      return { ...base, state: via === "history" ? "history" : "available", action: via };
    default:
      if (data.event.settings.entrances?.profile === false)
        return { ...base, state: "locked", action: "start" };
      return {
        ...base,
        state: "locked",
        action: profile.action,
        return_to: { event_id: data.event.id, via },
      };
  }
}
