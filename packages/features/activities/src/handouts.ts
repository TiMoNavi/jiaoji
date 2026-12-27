import type { ScheduleItem } from "@jiaoji/schema";
import type { Schedule } from "./activity-types";
import type { EventClock } from "./manage/clock";
import { validId } from "./manage/routes";

/** 重新授权会分配新位置。不能拿环节编号、收藏或上一次的附件代替本次授权。 */
export function handoutEntry(schedule: Schedule, itemId: string) {
  const entry = schedule.data.handouts?.[itemId];
  return entry && validId(entry) ? entry : undefined;
}

export function scheduleWithFiles(schedule: Schedule, draft = false) {
  if (draft || !schedule.open) return undefined;
  return schedule.config.items.some((item) => handoutEntry(schedule, item.id))
    ? schedule.id
    : undefined;
}

export function handoutAccess(
  schedule: Schedule,
  itemId: string,
  clock: Pick<EventClock, "draft" | "ended">,
) {
  const entry = handoutEntry(schedule, itemId);
  const active = schedule.open && !clock.draft;
  const live = active && !clock.ended;
  return {
    entry,
    read: active && !!entry,
    enable: live && !entry,
    upload: live && !!entry,
    revoke: !clock.draft && !!entry,
  };
}

export function withdrawsHandouts(
  activity: Schedule,
  saved?: ScheduleItem,
  next?: Pick<ScheduleItem, "title" | "speaker">,
) {
  if (!saved || !handoutEntry(activity, saved.id)) return false;
  return !next || saved.title !== next.title.trim() || saved.speaker !== next.speaker.trim();
}
