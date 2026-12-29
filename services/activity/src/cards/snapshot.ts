import type { Db } from "@jiaoji/db";
import { and, eq, or, sql } from "drizzle-orm";
import { isUpcoming } from "../opening";
import { activities } from "../db";
import type { ActivityCardsRequest, ActivityView, EventGate } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { BoardState } from "../board";
import type { CheckinState } from "../checkin";
import type { TaskState } from "../tasks";
import { confirmed } from "../attendance/ledger";
import { publishedEvent, viewer } from "../service/permissions";
import { createActivityRuntime, type ActivityRuntime } from "../service/runtime";
import { membersOf, present } from "../service/states";
import { listRows } from "../service/store";
import type { ActivityEvents, ActivitySignups, Row, Snapshot, Viewer } from "../service/types";

type Confirmed = { actor: Viewer; members: Snapshot["members"]; event: EventGate };

export type CardSnapshot = Confirmed & {
  rows: Row[];
  views: Map<string, ActivityView>;
  published: Set<string>;
  ended: boolean;
  now: Date;
  track?: string;
};

export type CardInput = { snapshot: CardSnapshot; view: ActivityView; row: Row };

export function cardReader(
  db: Db,
  signups: ActivitySignups,
  events: ActivityEvents,
  clock: () => Date,
) {
  // 不向账号服务查昵称。卡片只使用本板块的公开资料，作者引用由推荐服务另行复核。
  return createActivityRuntime(db, clock, async () => new Map(), signups, events);
}

const unavailable = () => new AppError("not_found", "活动或本次入场资格已变更，请刷新后查看");

async function confirm(
  runtime: ActivityRuntime,
  eventId: string,
  userId: string,
): Promise<Confirmed> {
  const [event, actor, members] = await Promise.all([
    publishedEvent(runtime, eventId),
    viewer(runtime, eventId, userId),
    membersOf(runtime, eventId),
  ]);
  if (!members.roles.has(userId) || !members.admissions.get(userId)) throw unavailable();
  if (event.ends_at !== null && !Number.isFinite(Date.parse(event.ends_at))) throw unavailable();
  return { event, actor, members };
}

export const openingTime = sql<string | null>`${activities.config}->>'opens_at'`;

async function openBoards(db: Db, eventId: string, now: Date) {
  const visible = and(
    eq(activities.eventId, eventId),
    eq(activities.kind, "board"),
    eq(activities.open, true),
  );
  const rows = await db
    .select({ id: activities.id, version: activities.version, opens_at: openingTime })
    .from(activities)
    .where(visible);
  // 先按开放时刻过滤，二次查询仍要求同一版，避免取到刚关闭或推迟的看板内容。
  const current = rows
    .filter((row) => !isUpcoming(row, now))
    .map((row) => and(eq(activities.id, row.id), eq(activities.version, row.version)));
  if (!current.length) return [];
  return db
    .select({ state: activities.state })
    .from(activities)
    .where(and(visible, or(...current)));
}

async function projectAuthors(db: Db, access: Confirmed, now: Date) {
  const ids = new Set([access.actor.userId]);
  if (!["members", "public"].includes(access.event.people_visibility)) return ids;
  if (access.event.ends_at && Date.parse(access.event.ends_at) <= now.getTime()) return ids;
  for (const row of await openBoards(db, access.event.id, now)) {
    for (const entry of Object.values((row.state as BoardState).entries)) {
      if (entry.members.includes(entry.owner) && access.members.admissions.has(entry.owner))
        ids.add(entry.owner);
    }
  }
  return ids;
}

export async function publicationTargets(runtime: ActivityRuntime, input: ActivityCardsRequest) {
  const access = await confirm(runtime, input.event_id.toLowerCase(), input.user_id.toLowerCase());
  const authors = await projectAuthors(runtime.db, access, runtime.clock());
  const targets = Array.from(authors, (user_id) => ({
    user_id,
    admission_id: access.members.admissions.get(user_id)!,
  }));
  return { targets };
}

function publications(access: Confirmed, input: ActivityCardsRequest, includeAuthors: boolean) {
  const { userId } = access.actor;
  const approved = new Set<string>();
  for (const { user_id, admission_id } of input.published ?? []) {
    if (!includeAuthors && user_id !== userId) continue;
    if (access.members.admissions.get(user_id) === admission_id) approved.add(user_id);
    else if (user_id === userId) throw unavailable();
  }
  if (!approved.has(userId)) throw new AppError("forbidden", "请先发布我的画像，完成后再回来找人");
  return approved;
}

/** 普通板块可回看没有入场编号的旧时间。首页和发现只据本次确认判断是否还需操作。 */
function thisAdmission(row: Row, access: Confirmed): Row {
  const { userId } = access.actor;
  const admission = access.members.admissions.get(userId);
  if (row.kind === "checkin") {
    const state = row.state as CheckinState;
    const own = state.present[userId];
    const present = own && confirmed(own, admission) ? { [userId]: own } : {};
    return { ...row, state: { ...state, present } };
  }
  if (row.kind === "tasks") {
    const state = row.state as TaskState;
    const own = Object.entries(state.done[userId] ?? {}).filter(
      ([, entry]) => typeof entry !== "string" && confirmed(entry, admission),
    );
    return { ...row, state: { ...state, done: { [userId]: Object.fromEntries(own) } } };
  }
  return row;
}

async function readViews(runtime: ActivityRuntime, access: Confirmed, rows: Row[], now: Date) {
  // 即使读者是工作人员也只算普通成员视图，不生成现场口令、进度名单或未公布成绩。
  const actor: Viewer = { ...access.actor, role: "member", onsite: false };
  const state = { actor, members: access.members, rows };
  const current = { ...runtime, clock: () => now };
  const open = rows.filter((row) => row.open);
  const views = await Promise.all(
    open.map((row) => present(current, thisAdmission(row, access), state)),
  );
  return new Map(views.map((view) => [view.id, view]));
}

/** 最后一次跨服务校验结束后再从一条查询取得本场全部板块，避免等待发布状态期间
 * 已关闭、撤下或换队的旧内容进入结果。不在数据库事务中等待其他服务。 */
export async function snapshot(
  runtime: ActivityRuntime,
  input: ActivityCardsRequest,
  purpose: "home" | "cards" | "team",
) {
  const eventId = input.event_id.toLowerCase();
  const userId = input.user_id.toLowerCase();
  const access = await confirm(runtime, eventId, userId);
  const published =
    purpose === "home" ? new Set<string>() : publications(access, input, purpose === "cards");
  const rows = await listRows(runtime.db, eventId);
  const now = runtime.clock();
  const views = await readViews(runtime, access, rows, now);
  const ended = access.event.ends_at !== null && Date.parse(access.event.ends_at) <= now.getTime();
  return {
    ...access,
    rows,
    now,
    views,
    published,
    ended,
    track: input.track,
  } satisfies CardSnapshot;
}
