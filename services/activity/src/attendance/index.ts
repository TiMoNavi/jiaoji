import type { Db } from "@jiaoji/db";
import type { ACTIVITY_INTERNAL, InternalApi, EventGate } from "@jiaoji/schema";
import { and, eq, exists, inArray, or, sql } from "drizzle-orm";
import { activities, activityActions } from "../db";
import { readGate, requirePublished } from "../service/permissions";
import { membersOf } from "../service/states";
import type { ActivityEvents, ActivitySignups, Snapshot } from "../service/types";
import { listSettings } from "../service/store";
import { configuredRows } from "../presets/status";
import { attendanceReaders } from "./boards";

type Reader = Pick<Db, "select">;
type Sources = ReturnType<typeof attendanceReaders>;

/** 用同一条查询读取各自声明的记录字段，不取模块口令和其他状态。 */
function boards(db: Reader, eventId: string, readers: Sources) {
  const sources = [...readers];
  const fields = sources.map(
    ([kind, reader]) => sql`when ${kind} then ${activities.state} -> ${reader.field}::text`,
  );
  // 撤销最后一次补签后，已用过的签到仍按零人计算。模板里直接关闭的板块则不算启用。
  const actions = sources.map(([kind, reader]) =>
    and(eq(activities.kind, kind), inArray(activityActions.action, [...reader.actions])),
  );
  const receipts = db
    .select({ id: activityActions.id })
    .from(activityActions)
    .where(and(eq(activityActions.activityId, activities.id), or(...actions)));
  return db
    .select({
      id: activities.id,
      version: activities.version,
      kind: activities.kind,
      open: activities.open,
      records: sql<unknown>`case ${activities.kind} ${sql.join(fields, sql` `)} end`,
      used: exists(receipts).mapWith(Boolean),
    })
    .from(activities)
    .where(and(eq(activities.eventId, eventId), inArray(activities.kind, [...readers.keys()])));
}

export async function countAttendance(
  db: Reader,
  event: Pick<EventGate, "id" | "template_id">,
  members: Snapshot["members"],
  configured?: readonly { id: string; open: boolean; version: number }[],
) {
  const eventId = event.id;
  const open = new Map<string, number>();
  const readers = attendanceReaders();
  const attended = new Set<string>();
  let enabled = false;
  if (!readers.size) return { enabled, user_ids: [] };
  for (const row of await boards(db, eventId, readers)) {
    const { recorded, userIds } = readers.get(row.kind)!.read(row.records, members);
    if (row.used || recorded) enabled = true;
    if (row.open) open.set(row.id, row.version);
    for (const id of userIds) attended.add(id);
  }
  // 预设中空着的分场签到不算启用。已有历史签到时仍按原签到口径复盘。
  if (!enabled && open.size) {
    const ready = configured ?? configuredRows(await listSettings(db, eventId), event);
    enabled = ready.some((row) => row.open && open.get(row.id) === row.version);
  }
  return { enabled, user_ids: [...attended].sort() };
}

/** 此集合只用于复盘。现场推荐的筛选条件只看仍然打开的签到板块。 */
export function createAttendance(
  db: Reader,
  signups: Pick<ActivitySignups, "roster">,
  events: ActivityEvents,
): Pick<InternalApi<typeof ACTIVITY_INTERNAL>, "attendance"> {
  return {
    async attendance({ event_id }) {
      const eventId = event_id.toLowerCase();
      const [members, event] = await Promise.all([
        membersOf({ signups }, eventId),
        readGate({ events }, eventId),
      ]);
      // 只有复盘读取历史签到。现场查询、推荐池和写入仍各自要求已发布。
      const history = event?.status === "cancelled" ? event : requirePublished(event);
      // 名单核验期间工作人员仍可撤销补签，最后一步才按同一快照读取签到和操作历史。
      return countAttendance(db, history, members);
    },
  };
}
