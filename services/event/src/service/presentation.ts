import type { Counts, EventRow, EventSignups } from "./types";
import {
  resolveEventSettings,
  waitlistEnabled,
  closedEntrances,
  type EventGate,
  type EventKind,
  type EventStatus,
  type JoinPolicy,
  type OwnedEvent,
  type PeopleVisibility,
} from "@jiaoji/schema";
import { countsOf, memberOf } from "./members";
import { memberCan } from "@jiaoji/policy";
import { notFound } from "./access";
import { announcementState } from "./announcement";
import { templateOf } from "../setup/reservation";

export function publication(row: EventRow) {
  const status = row.status as EventStatus;
  // 发布时保存的场景只用于展示，不放进主办方能改的板块设置。
  const artwork = row.settings.artwork;
  const published = artwork ? { status, artwork } : { status };
  if (status !== "cancelled" || !row.cancelledAt) return published;
  return {
    ...published,
    cancellation: { at: row.cancelledAt.toISOString(), reason: row.cancellationReason ?? "" },
  };
}

export function owned(row: EventRow, count: Counts, userId: string): OwnedEvent {
  return {
    id: row.id,
    ...publication(row),
    template_id: templateOf(row),
    code: row.inviteCode,
    kind: row.kind as EventKind,
    audience: row.audience,
    join_policy: row.joinPolicy as JoinPolicy,
    people_visibility: row.peopleVisibility as PeopleVisibility,
    registration_paused: row.registrationPaused,
    join_deadline: row.joinDeadline?.toISOString() ?? null,
    announcement: row.announcement,
    ...announcementState(row),
    settings: resolveEventSettings(row.settings),
    info: row.info,
    member_count: count.active,
    pending_count: count.pending,
    waitlisted_count: count.waitlisted ?? 0,
    is_owner: row.createdBy === userId.toLowerCase(),
  };
}

/** 页面展示在写入结束后读取最新人数。 */
export async function present(signups: EventSignups, row: EventRow, userId: string) {
  const count = await countsOf(signups, row.id);
  const event = owned(row, count, userId);
  // 已报名人数本来就不计创建者，只有以参加者身份兼任管理员的人需要扣除本人。
  const viewer = event.is_owner ? null : await memberOf(signups, row.id, userId);
  if (!event.is_owner && (viewer?.event_id !== row.id || !memberCan(viewer, "manage")))
    throw notFound();
  const included = viewer?.role === "member" && viewer.state === "active";
  const recipients = Math.max(0, count.active - Number(included));
  return { ...event, announcement_recipient_count: recipients };
}

/** 活动是不是已经结束（填了结束时间，并且已经过了）。没填结束时间的活动不会自己结束，要主办方点“结束” */
export function endedAt(info: { ends_at: string | null }, now: Date) {
  return info.ends_at !== null && Date.parse(info.ends_at) <= now.getTime();
}

export const gateOf = (row: EventRow): EventGate => ({
  id: row.id,
  title: row.info.title,
  status: row.status,
  invite_code: row.inviteCode,
  join_policy: row.joinPolicy,
  people_visibility: row.peopleVisibility,
  registration_paused: row.registrationPaused,
  ...closedEntrances(
    row.status === "cancelled"
      ? { ...row.settings.entrances, people: false }
      : row.settings.entrances,
  ),
  ...(row.settings.admissions_closed || row.status === "cancelled"
    ? { admissions_closed: true }
    : {}),
  join_deadline: row.joinDeadline?.toISOString() ?? null,
  capacity: row.info.capacity,
  starts_at: row.info.starts_at,
  time_pending: Boolean(row.info.time_pending),
  untimed: Boolean(row.info.untimed),
  waitlist_enabled: waitlistEnabled(row.info),
  // 旧客户端只交类别时，沿用已配置的整场签到，不推断模板的分场要求。
  template_id: row.templateId,
  ends_at: row.info.ends_at,
  created_at: row.createdAt.toISOString(),
});
