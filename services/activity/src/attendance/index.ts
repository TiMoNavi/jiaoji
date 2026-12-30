import type { Db } from "@jiaoji/db";
import type { ACTIVITY_INTERNAL, InternalApi } from "@jiaoji/schema";
import { and, eq, exists, inArray, sql } from "drizzle-orm";
import { activities, activityActions } from "../db";
import { publishedEvent } from "../service/permissions";
import { membersOf } from "../service/states";
import type { ActivityEvents, ActivitySignups, Snapshot } from "../service/types";
import { attendanceSources, currentAttendees } from "./ledger";

type Checkins = Record<string, { admissionId?: string }>;
type Board = { open: boolean; present: Checkins; used: boolean };
type Reader = Pick<Db, "select">;

function checkinBoards(db: Reader, eventId: string) {
  // 撤销最后一次补签后，已用过的签到仍按零人计算。模板里直接关闭的板块则不算启用。
  const receipts = db
    .select({ id: activityActions.id })
    .from(activityActions)
    .where(
      and(
        eq(activityActions.activityId, activities.id),
        inArray(
          activityActions.action,
          attendanceSources.flatMap((block) => Object.keys(block.actions)),
        ),
      ),
    );
  return db
    .select({
      open: activities.open,
      present: sql<Checkins>`${activities.state}->'present'`,
      used: exists(receipts).mapWith(Boolean),
    })
    .from(activities)
    .where(
      and(
        eq(activities.eventId, eventId),
        inArray(
          activities.kind,
          attendanceSources.map((block) => block.kind),
        ),
      ),
    );
}

function countAttendance(all: Board[], members: Snapshot["members"]) {
  const attended = new Set<string>();
  let enabled = false;
  for (const row of all) {
    if (row.open || row.used || Object.keys(row.present).length) enabled = true;
    for (const id of currentAttendees(row.present, members)) attended.add(id);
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
      const [members] = await Promise.all([
        membersOf({ signups }, eventId),
        publishedEvent({ events }, eventId),
      ]);
      // 名单核验期间工作人员仍可撤销补签，最后一步才按同一快照读取签到和操作历史。
      return countAttendance(await checkinBoards(db, eventId), members);
    },
  };
}
