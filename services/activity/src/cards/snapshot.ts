import type { Db } from "@jiaoji/db";
import { and, eq } from "drizzle-orm";
import { activities } from "../db";
import type {
  ActivityHomeRequest,
  ActivityView,
  EventGate,
  InternalApi,
  PROFILE_INTERNAL,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { BoardState } from "../board";
import { publishedEvent, viewer } from "../service/permissions";
import { createActivityRuntime, type ActivityRuntime } from "../service/runtime";
import { membersOf, present } from "../service/states";
import { listRows } from "../service/store";
import type { ActivityEvents, ActivitySignups, Row, Snapshot, Viewer } from "../service/types";

export type Publications = Pick<InternalApi<typeof PROFILE_INTERNAL>, "publishedUserIds">;
type Reader = { runtime: ActivityRuntime; profiles: Publications };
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
  profiles: Publications,
  clock: () => Date,
) {
  // 不向账号服务查昵称。卡片只使用本板块的公开资料，作者引用由推荐服务另行复核。
  const runtime = createActivityRuntime(db, clock, async () => new Map(), signups, events);
  return { runtime, profiles };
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

async function projectAuthors(db: Db, access: Confirmed) {
  const ids = new Set([access.actor.userId]);
  if (!["members", "public"].includes(access.event.people_visibility)) return ids;
  const rows = await db
    .select({ state: activities.state })
    .from(activities)
    .where(
      and(
        eq(activities.eventId, access.event.id),
        eq(activities.kind, "board"),
        eq(activities.open, true),
      ),
    );
  for (const row of rows) {
    for (const entry of Object.values((row.state as BoardState).entries)) {
      if (access.members.admissions.has(entry.owner)) ids.add(entry.owner);
    }
  }
  return ids;
}

async function publications(reader: Reader, access: Confirmed, includeAuthors: boolean) {
  const { userId } = access.actor;
  const ids = includeAuthors ? [...(await projectAuthors(reader.runtime.db, access))] : [userId];
  const answer = await reader.profiles.publishedUserIds({ ids }).catch(() => {
    throw new AppError("unavailable", "暂时无法确认画像是否发布，请稍后重试");
  });
  const approved = new Set(answer.ids);
  if (!approved.has(userId)) throw new AppError("forbidden", "请先发布我的画像，完成后再回来找人");
  return new Set(ids.filter((id) => approved.has(id)));
}

async function readViews(runtime: ActivityRuntime, access: Confirmed, rows: Row[], now: Date) {
  // 即使读者是工作人员也只算普通成员视图，不生成现场口令、进度名单或未公布成绩。
  const actor: Viewer = { ...access.actor, role: "member", onsite: false };
  const state = { actor, members: access.members, rows };
  const current = { ...runtime, clock: () => now };
  const open = rows.filter((row) => row.open);
  const views = await Promise.all(open.map((row) => present(current, row, state)));
  return new Map(views.map((view) => [view.id, view]));
}

/** 最后一次跨服务校验结束后再从一条查询取得本场全部板块，避免等待发布状态期间
 * 已关闭、撤下或换队的旧内容进入结果。不在数据库事务中等待其他服务。 */
export async function snapshot(
  reader: Reader,
  input: ActivityHomeRequest,
  purpose: "home" | "cards" | "team",
) {
  const eventId = input.event_id.toLowerCase();
  const userId = input.user_id.toLowerCase();
  const first = await confirm(reader.runtime, eventId, userId);
  const published =
    purpose === "home" ? new Set<string>() : await publications(reader, first, purpose === "cards");
  const access = purpose === "home" ? first : await confirm(reader.runtime, eventId, userId);
  if (first.members.admissions.get(userId) !== access.members.admissions.get(userId))
    throw unavailable();
  for (const author of published) {
    if (first.members.admissions.get(author) !== access.members.admissions.get(author))
      published.delete(author);
  }
  const rows = await listRows(reader.runtime.db, eventId);
  const now = reader.runtime.clock();
  const views = await readViews(reader.runtime, access, rows, now);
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
