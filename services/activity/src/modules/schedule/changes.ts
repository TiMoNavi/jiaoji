import type { NotificationTarget, ScheduleConfig, ScheduleItem } from "@jiaoji/schema";
import type { ActivityEdit } from "../../framework";
import type { Row } from "../../service/types";

export interface ScheduleState {
  favorites: Record<string, string[]>;
  /** 当次授权由服务端生成，不能从环节编号恢复。 */
  handouts?: Record<string, string>;
  /** 只保留每个在册环节最近一次改期的板块版本，旧配置不需要补数据。 */
  revisions?: Record<string, number>;
  reopenedAtVersion?: number;
}

function moved(before: ScheduleItem, after: ScheduleItem) {
  return (
    before.track !== after.track ||
    before.location !== after.location ||
    Date.parse(before.starts_at) !== Date.parse(after.starts_at) ||
    (before.ends_at && Date.parse(before.ends_at)) !== (after.ends_at && Date.parse(after.ends_at))
  );
}

function retainedScheduleData(edit: ActivityEdit<ScheduleConfig, ScheduleState>) {
  const previous = new Map(edit.before.config.items.map((item) => [item.id, item]));
  const versions: Record<string, number> = {};
  const handouts: Record<string, string> = {};
  for (const item of edit.after.config.items) {
    const prior = previous.get(item.id);
    if (!prior) continue;
    const slot = edit.state.handouts?.[item.id];
    if (slot && prior.title === item.title && prior.speaker === item.speaker)
      handouts[item.id] = slot;
    const last = edit.state.revisions?.[item.id];
    if (moved(prior, item)) versions[item.id] = edit.version;
    else if (last) versions[item.id] = last;
  }
  return { revisions: versions, ...(Object.keys(handouts).length ? { handouts } : {}) };
}

export function reviseSchedule(edit: ActivityEdit<ScheduleConfig, ScheduleState>) {
  const known = new Set(edit.after.config.items.map((item) => item.id));
  const state: ScheduleState = {
    favorites: {},
    ...retainedScheduleData(edit),
    reopenedAtVersion:
      !edit.before.open && edit.after.open ? edit.version : edit.state.reopenedAtVersion,
  };
  const recipients: string[] = [];
  for (const [id, favorites] of Object.entries(edit.state.favorites)) {
    const retained = favorites.filter((item) => known.has(item));
    if (!retained.length) continue;
    state.favorites[id] = retained;
    if (
      edit.after.open &&
      edit.members.has(id) &&
      retained.some((item) => state.revisions?.[item] === edit.version)
    )
      recipients.push(id);
  }
  if (!recipients.length) return { state };
  return { state, notification: { kind: "schedule" as const, recipients } };
}

/** 通知服务先验证收件人，业务服务还要确认当前成员资格及对应的收藏。 */
export function scheduleChangeAvailable(
  row: Row | undefined,
  target: NotificationTarget & { user_id: string },
  active: boolean,
) {
  if (!active || target.kind !== "schedule" || row?.kind !== "schedule" || !row.open) return false;
  if (
    row.eventId !== target.event_id ||
    row.id !== target.target_id ||
    row.version < target.version
  )
    return false;
  const state = row.state as ScheduleState;
  return (
    state.favorites[target.user_id]?.some((item) => state.revisions?.[item] === target.version) ??
    false
  );
}
