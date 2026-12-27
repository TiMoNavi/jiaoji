import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { EventStatus, JoinPolicy, type RosterEvent } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { events } from "../db";
import { lockedRow, notFound } from "./access";
import { checkInFlight } from "./join-checks";
import { countsOf } from "./members";
import type { EventRuntime } from "./runtime";
import type { EventRow } from "./types";

export const rosterEvent = (row: EventRow): RosterEvent => ({
  id: row.id,
  title: row.info.title,
  ends_at: row.info.ends_at ?? null,
  status: EventStatus.parse(row.status),
  join_policy: JoinPolicy.parse(row.joinPolicy),
  ...(row.settings.admissions_closed ? { admissions_closed: true } : {}),
});

export function ensureIdle(row: EventRow, now: Date) {
  if (row.rosterChangeUntil && row.rosterChangeUntil > now)
    throw new AppError("conflict", "名单正在修改，请稍后重试");
}

/** 本服务持久化短时占用，不在数据库事务里等名单服务。 */
export async function beginRosterChange(runtime: EventRuntime, eventId: string) {
  return runtime.db.transaction(async (tx) => {
    const row = await lockedRow(tx, eventId);
    const now = runtime.clock();
    ensureIdle(row, now);
    const token = randomUUID();
    await tx
      .update(events)
      .set({ rosterChange: token, rosterChangeUntil: new Date(now.getTime() + 60_000) })
      .where(eq(events.id, eventId));
    return { token, event: rosterEvent(row) };
  });
}

export async function finishRosterChange(runtime: EventRuntime, eventId: string, token: string) {
  await runtime.db
    .update(events)
    .set({ rosterChangeUntil: null })
    .where(and(eq(events.id, eventId), eq(events.rosterChange, token)));
  return {};
}

async function enrollmentStatus(runtime: EventRuntime, event_id: string) {
  try {
    return await runtime.rosters.enrollment({ event_id });
  } catch {
    throw new AppError("unavailable", "暂时无法核对名单，请稍后重试。其他设置仍可单独保存");
  }
}

export type EnrollmentCheck = {
  token: string | null;
  latestJoin: string | null;
  status: string;
  policy: string;
  ready: boolean;
};

export async function inspectEnrollment(
  runtime: EventRuntime,
  eventId: string,
  action: "switch" | "publish",
): Promise<EnrollmentCheck | undefined> {
  const [row] = await runtime.db.select().from(events).where(eq(events.id, eventId));
  if (!row) throw notFound();
  if (action === "publish" && (row.status === "published" || row.joinPolicy !== "roster")) return;
  if (action === "switch" && row.joinPolicy === "roster") return;
  ensureIdle(row, runtime.clock());
  if (row.status === "published") await checkInFlight(runtime, eventId);
  const { configured, admits, ready } = await enrollmentStatus(runtime, eventId);
  if (configured && !admits)
    throw new AppError("conflict", "名单目前只填资料。先将用途改为直通，再选择仅名单");
  if (row.status === "published" && (await countsOf(runtime.signups, eventId)).pending > 0)
    throw new AppError("conflict", "请先处理待审批的报名，再改为仅名单");
  return {
    token: row.rosterChange,
    latestJoin: row.latestJoin,
    status: row.status,
    policy: row.joinPolicy,
    ready: configured && admits && ready,
  };
}

/** 读名单和锁住活动之间，哪怕另一项修改已做完，也必须重查。 */
export function verifyEnrollment(
  row: EventRow,
  now: Date,
  check: EnrollmentCheck | undefined,
  live: boolean,
) {
  ensureIdle(row, now);
  if (
    !check ||
    check.token !== row.rosterChange ||
    check.latestJoin !== row.latestJoin ||
    check.status !== row.status ||
    check.policy !== row.joinPolicy
  )
    throw new AppError("conflict", "入场设置刚刚有变化，请刷新后重试");
  if (live && !check.ready)
    throw new AppError("conflict", "仅名单活动请先导入有效名单，并设置可用的核验方式");
}
