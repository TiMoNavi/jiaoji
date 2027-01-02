import { rosterEvent, checkOwner } from "./enrollment";
import type { EventRuntime } from "./runtime";
import type { EventRow } from "./types";
import {
  artworkFor,
  EventContext,
  InviteCode,
  PublicEventSettings,
  resolveEventSettings,
  findWidgetEntry,
  type EventGate,
  type EventStatus,
  type EventSummary,
  type JoinPolicy,
  type MemberState,
  type MyEvents,
  type PeopleVisibility,
} from "@jiaoji/schema";
import { countsOf, memberOf, roleOf } from "./members";
import { events } from "../db";
import { currentSchedule } from "../phases/advance";
import { gapAt } from "../phases/read";
import { and, desc, eq, inArray } from "drizzle-orm";
import { publishedByCode } from "./invitation";
import { AppError } from "@jiaoji/server";
import { memberCan, registrationState } from "@jiaoji/policy";
import { templateOf } from "../setup/reservation";
import { gateOf, publication } from "./presentation";
import { notFound } from "./access";
import { announcementState } from "./announcement";

async function membershipsFor(runtime: EventRuntime, userId: string) {
  const { signups } = runtime;

  const { items } = await signups.memberships({ user_id: userId });
  const members = new Map(
    items
      .filter((item) => ["active", "pending", "waitlisted"].includes(item.state))
      .map((item) => [item.event_id, item]),
  );
  return members;
}

function eventSummary(
  event: EventRow,
  members: Awaited<ReturnType<typeof membershipsFor>>,
  totals: Map<string, number>,
  userId: string,
): EventSummary {
  const member = members.get(event.id)!;
  const creator = event.createdBy === userId.toLowerCase();
  return {
    id: event.id,
    status: event.status as EventStatus,
    artwork: event.status === "draft" ? artworkFor(templateOf(event)) : event.settings.artwork,
    poster_id: event.status === "cancelled" ? undefined : event.settings.poster_id,
    // 待审批的人本来就是凭码进来的，保留链接让他能回到活动主页
    code: event.inviteCode,
    title: event.info.title,
    time_pending: Boolean(event.info.time_pending),
    untimed: Boolean(event.info.untimed),
    starts_at: event.info.starts_at,
    ends_at: event.info.ends_at,
    location: event.info.location,
    role: event.status === "cancelled" ? (creator ? "organizer" : "member") : roleOf(member),
    state: member.state as MemberState,
    member_count: totals.get(event.id) ?? 0,
  };
}

export async function mine(runtime: EventRuntime, userId: string): Promise<MyEvents> {
  const { db, signups } = runtime;

  const members = await membershipsFor(runtime, userId);
  const rows = members.size
    ? await db
        .select()
        .from(events)
        .where(inArray(events.id, [...members.keys()]))
        .orderBy(desc(events.createdAt))
    : [];
  const totals = new Map(
    (await signups.counts({ event_ids: rows.map((row) => row.id) })).items.map((item) => [
      item.event_id,
      item.active,
    ]),
  );
  const all = rows.map((event) => eventSummary(event, members, totals, userId));
  return {
    organized: all.filter((item) => item.role === "organizer"),
    joined: all.filter((item) => item.role === "member"),
  };
}

/** 无编号的旧邀请链接仅进入原件，不把新入口名称、管理顺序或权限配置带给访客。 */
function invitationSettings(row: EventRow) {
  const settings = resolveEventSettings(row.settings);
  const original = findWidgetEntry(settings, "plaza");
  const linked = findWidgetEntry(settings, "album");
  return PublicEventSettings.parse({
    ...settings,
    plaza: {
      enabled: original?.open ?? false,
      posting: original?.posting ?? settings.plaza.posting,
    },
    album: { enabled: linked?.open ?? false },
  });
}

/** 邀请页上活动这一侧的内容；报名情况归报名服务，由分享服务拼 */
export async function invite(runtime: EventRuntime, code: string) {
  const { db, clock } = runtime;

  const invite = InviteCode.safeParse(code.toUpperCase());
  if (!invite.success) return null;
  // 旧链接显示取消原因。报名和名单核验仍只使用 publishedByCode。
  const [row] = await db
    .select()
    .from(events)
    .where(
      and(eq(events.inviteCode, invite.data), inArray(events.status, ["published", "cancelled"])),
    );
  if (!row) return null;
  return {
    id: row.id,
    ...publication(row),
    code: row.inviteCode!,
    join_policy: row.joinPolicy as JoinPolicy,
    people_visibility: row.peopleVisibility as PeopleVisibility,
    announcement:
      row.status === "published" && announcementState(row).announcement_public
        ? row.announcement
        : "",
    settings: invitationSettings(row),
    registration:
      row.status === "cancelled" ? ("closed" as const) : registrationState(gateOf(row), clock()),
    join_deadline: row.joinDeadline?.toISOString() ?? null,
    info: row.info,
  };
}

/** 主办方信息，给本场成员的助手用。负责人的名字和参加者名单同一条规则：名单不公开就不给 */
export async function hosts(
  runtime: Pick<EventRuntime, "db" | "signups" | "cardsOf">,
  userId: string,
  eventId: string,
) {
  const { db, signups, cardsOf } = runtime;

  const [row] = await db.select().from(events).where(eq(events.id, eventId));
  const viewer = row && (await memberOf(signups, row.id, userId));
  if (!row || viewer?.event_id !== row.id) throw notFound();
  const organizer = memberCan(viewer, "manage");
  if (!organizer && (viewer.state !== "active" || row.status !== "published")) {
    throw notFound();
  }
  const visible = organizer || row.peopleVisibility !== "organizer";
  const hosts = visible ? (await signups.organizers({ event_id: eventId })).ids : [];
  const cards = await cardsOf(hosts);
  return {
    organizer_name: row.info.organizer_name,
    announcement: row.announcement,
    notes: row.info.notes,
    highlights: row.info.highlights.map(({ title, text }) => ({ title, text })),
    fee: row.info.fee,
    capacity: row.joinPolicy === "roster" ? null : row.info.capacity,
    people: [...cards.values()]
      .filter((card) => card.status === "active")
      .map((card) => ({ id: card.id, name: card.displayName })),
    ...(visible ? {} : { note: "这场活动的名单不对参与者公开，只能告诉用户主办方名称" }),
  };
}

export async function brief(
  runtime: Pick<EventRuntime, "db" | "cardsOf">,
  input: { event_id?: string; invite_code?: string; admission?: true },
) {
  const { db } = runtime;

  let row;
  if (input.invite_code) {
    row = await publishedByCode(db, input.invite_code).catch((error: unknown) => {
      if (error instanceof AppError && error.code === "not_found") return undefined;
      throw error;
    });
  } else if (input.event_id) {
    [row] = await db.select().from(events).where(eq(events.id, input.event_id));
  }
  if (!row) return null;
  if (input.admission && row.status === "published" && !row.settings.admissions_closed)
    return checkOwner(runtime, row);
  return rosterEvent(row);
}

/** 报名服务判断能不能报名时要看的几项 */
export async function gates(
  runtime: Pick<EventRuntime, "db">,
  input: { event_ids?: string[]; invite_code?: string },
): Promise<EventGate[]> {
  const { db } = runtime;

  if (input.invite_code) {
    const row = await publishedByCode(db, input.invite_code).catch((error: unknown) => {
      if (error instanceof AppError && error.code === "not_found") return undefined;
      throw error;
    });
    return row ? [gateOf(row)] : [];
  }
  if (!input.event_ids?.length) return [];
  const rows = await db.select().from(events).where(inArray(events.id, input.event_ids));
  return rows.map(gateOf);
}

/** 画像模块和推荐模块的读接口。含面向人群，不要原样返回给浏览器 */
export async function context(
  runtime: EventRuntime,
  eventId: string,
): Promise<EventContext | null> {
  const { db, signups } = runtime;

  const state = await currentSchedule(db, eventId, runtime.clock);
  if (!state || state.row.status !== "published" || !state.profile) return null;
  const { row, profile, now } = state;
  return EventContext.parse({
    id: row.id,
    title: row.info.title,
    description: row.info.description,
    code: row.inviteCode ?? undefined,
    starts_at: row.info.starts_at ?? undefined,
    ends_at: row.info.ends_at ?? undefined,
    location: row.info.location,
    registered_count: (await countsOf(signups, eventId)).active,
    profile,
    current_phase: row.activePhase ?? undefined,
    phase_version: row.phaseRevision,
    phase_gap: gapAt(row, profile, now),
    next_phase_at: row.nextPhaseAt?.toISOString(),
  });
}
