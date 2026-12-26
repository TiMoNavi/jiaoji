import type { ActivityHomeSession, MemberHome, MemberHomeSlot } from "@jiaoji/schema";
import type { HomeData } from "./sources";

export function inTrack(item: ActivityHomeSession | null, track: string | null) {
  return item && (!track || !item.track || item.track === track) ? item : null;
}

export function scheduleFor(data: HomeData, slots: MemberHomeSlot[]): MemberHome["schedule"] {
  const { activity, track, event } = data;
  if (!activity) return { mode: "unavailable", message: "暂时无法查看日程，请刷新重试" };
  const { agenda, starts_at } = event.info;
  const open = slots.some((slot) => slot.kind === "schedule" && slot.status !== "closed");
  const schedule = open ? activity.schedule : null;
  const previous = inTrack(schedule?.previous ?? null, track);
  if (event.ended) return { mode: "recap", previous, agenda: previous ? [] : agenda };
  const next = inTrack(schedule?.next ?? null, track);
  if (event.phase_gap) return { mode: "break", next };
  if (!schedule)
    return agenda.length ? { mode: "basic", agenda } : { mode: "empty", message: "暂无安排" };
  const upcoming = schedule.upcoming.filter((item) => inTrack(item, track));
  if (starts_at && Date.parse(event.as_of) < Date.parse(starts_at) && upcoming.length) {
    return { mode: "upcoming", upcoming };
  }
  const current = inTrack(schedule.current, track);
  if (current) return { mode: "current", current, next };
  if (previous && next) return { mode: "break", next };
  if (upcoming.length) return { mode: "upcoming", upcoming };
  if (next) return { mode: "upcoming", upcoming: [next] };
  if (previous) return { mode: "recap", previous, agenda: [] };
  return { mode: "empty", message: track ? "本会场暂无安排" : "暂无安排" };
}
