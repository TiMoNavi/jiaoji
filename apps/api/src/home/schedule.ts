import type { ActivityHomeSession, MemberHome } from "@jiaoji/schema";
import { blockDefinition } from "@jiaoji/schema";
import type { HomeData } from "./sources";

function sessions({ activity, track }: HomeData) {
  if (!activity) return null;
  const open = new Set(
    activity.modules
      .filter(
        (item) =>
          blockDefinition(item.kind).provides.includes("sessions") && item.status !== "closed",
      )
      .map((item) => item.activity_id),
  );
  if (!open.size) return null;
  const visible = (item: ActivityHomeSession | null): item is ActivityHomeSession =>
    item !== null && open.has(item.activity_id) && (!track || !item.track || item.track === track);
  const { current, next, previous, upcoming } = activity.schedule;
  return {
    current: visible(current) ? current : null,
    next: visible(next) ? next : null,
    previous: visible(previous) ? previous : null,
    upcoming: upcoming.filter(visible),
  };
}

export function scheduleFor(data: HomeData) {
  const schedule = sessions(data);
  const selected = data.event.ended
    ? schedule?.previous
    : (schedule?.current ?? schedule?.next ?? schedule?.upcoming[0]);
  return { selected: selected ?? null, display: displaySchedule(data, schedule) };
}

function displaySchedule(
  data: HomeData,
  schedule: ReturnType<typeof sessions>,
): MemberHome["schedule"] {
  const { activity, track, event } = data;
  if (!activity) return { mode: "unavailable", message: "暂时无法查看日程，请刷新重试" };
  const { agenda, starts_at } = event.info;
  const previous = schedule?.previous ?? null;
  if (event.ended) return { mode: "recap", previous, agenda: previous ? [] : agenda };
  const next = schedule?.next ?? null;
  if (!schedule)
    return agenda.length ? { mode: "basic", agenda } : { mode: "empty", message: "暂无安排" };
  if (event.phase_gap) return { mode: "break", next };
  const { current, upcoming } = schedule;
  if (starts_at && Date.parse(event.as_of) < Date.parse(starts_at) && upcoming.length) {
    return { mode: "upcoming", upcoming };
  }
  if (current) return { mode: "current", current, next };
  if (previous && next) return { mode: "break", next };
  if (upcoming.length) return { mode: "upcoming", upcoming };
  if (next) return { mode: "upcoming", upcoming: [next] };
  if (previous) return { mode: "recap", previous, agenda: [] };
  return { mode: "empty", message: track ? "本会场暂无安排" : "暂无安排" };
}
