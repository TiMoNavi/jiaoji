import type { ActivityRuntime } from "./runtime";
import { attendanceOverview } from "../attendance/boards";
import { checkinReferences } from "../attendance/reference";
import { feedbackSections } from "../feedback";
import type { OnsiteQuery } from "../framework";
import type { Row, Viewer } from "./types";
import type { ActivityList, OnsitePeople, ReportSection, ReportTable } from "@jiaoji/schema";
import {
  assertBeforeEnd,
  assertOpen,
  assertRunning,
  eventDeadline,
  manager,
  permits,
  viewer,
} from "./permissions";
import { context, membersOf, moduleOf, present } from "./states";
import { find, listRows } from "./store";
import { AppError } from "@jiaoji/server";

export async function list(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  purpose?: "assistant",
): Promise<ActivityList> {
  const { db } = runtime;

  const actor = { ...(await viewer(runtime, eventId, userId)), purpose };
  const members = await membersOf(runtime, eventId);
  const snapshot = { actor, members, rows: await listRows(db, eventId) };
  const items = await Promise.all(snapshot.rows.map((row) => present(runtime, row, snapshot)));
  const { role, participant, onsite } = snapshot.actor;
  return { role, participant, onsite, items };
}

export async function report(runtime: ActivityRuntime, userId: string, eventId: string) {
  const { db } = runtime;

  const actor = await manager(runtime, eventId, userId);
  const members = await membersOf(runtime, eventId);
  const snapshot = { actor, members, rows: await listRows(db, eventId) };
  const sections: ReportSection[] = [];
  const tables: ReportTable[] = [];
  const attendance = attendanceOverview(snapshot);
  const counts = new Map<string, number>();
  for (const row of snapshot.rows) {
    const module = moduleOf(row.kind);
    if (!module.report) continue;
    // 同一种板块开了几个时，表名带上序号
    const nth = (counts.get(row.kind) ?? 0) + 1;
    counts.set(row.kind, nth);
    const title = nth > 1 ? `${module.title} ${nth}` : module.title;
    const { metrics, table } = await module.report(await context(runtime, row, snapshot));
    if (row.kind === "checkin") attendance.collect(row, title, metrics);
    sections.push({ title, metrics });
    if (table) tables.push({ name: title, ...table });
  }
  attendance.append(sections, tables);
  sections.push(...(await feedbackSections(runtime, userId, eventId)));
  return { sections, tables };
}

async function onsitePeople(
  runtime: ActivityRuntime,
  actor: Viewer,
  row: Row,
  rows: Row[],
  query: OnsiteQuery<never, never>,
): Promise<OnsitePeople> {
  const action = moduleOf(row.kind).actions[query.targetsOf];
  if (!actor.onsite || !action || !permits(action, actor)) {
    throw new AppError("forbidden", "只有本场负责补签或确认任务的人能查看");
  }
  assertOpen(row, actor, action);
  const end = await eventDeadline(runtime, row.eventId);
  const members = await membersOf(runtime, row.eventId);
  if (!members.roles.has(actor.userId)) throw new AppError("not_found", "活动不存在");

  const current = await context(runtime, row, { actor, members, rows });
  if (actor.role !== "organizer") assertBeforeEnd(end, current.now);
  query.checkAvailability(current);
  const ids = [...members.roles]
    .filter(([id, role]) => role === "member" && members.admissions.has(id))
    .map(([id]) => id)
    .filter((id) => query.includeSelf || id !== actor.userId);

  const cards = await runtime.cards(ids);
  const references = row.kind === "checkin" ? checkinReferences(members.admissions) : undefined;
  const items = ids.flatMap((user_id) => {
    const card = cards.get(user_id);
    const reference = references?.get(user_id);
    if (card?.status !== "active") return [];
    return [
      { user_id, display_name: card.displayName, ...(reference && { checkin_ref: reference }) },
    ];
  });
  return { items, self_id: actor.userId };
}

export async function query(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  name: string,
  expectedVersion?: number,
) {
  const { db } = runtime;

  const actor = await viewer(runtime, eventId, userId);
  const { row, rows } = await db.transaction(async (tx) => {
    const row = await find(tx, eventId, id);
    return { row, rows: await listRows(tx, eventId) };
  });
  const queries = moduleOf(row.kind).queries ?? {};
  const query = Object.hasOwn(queries, name) ? queries[name] : undefined;
  if (!query) throw new AppError("not_found", "没有这个查询");
  if ("targetsOf" in query) return onsitePeople(runtime, actor, row, rows, query);
  if (query.versioned && row.version !== expectedVersion) throw expiredView();
  if (!permits(query, actor)) {
    throw new AppError("forbidden", "你不能查看这个");
  }
  if (query.liveOnly) assertOpen(row, actor, { whenClosed: "nobody" });
  const deadline = query.liveOnly ? await assertRunning(runtime, eventId, actor, true) : null;
  const members = await membersOf(runtime, eventId);
  const execution = await context(runtime, row, { actor, members, rows });
  assertBeforeEnd(deadline, execution.now);
  const result = await query.run(execution);
  if (query.versioned) await confirmRead(runtime, actor, row, members.admissions.get(userId));
  return result;
}

function expiredView() {
  return new AppError("conflict", "内容或访问权限有变化，请刷新后再查看");
}

async function confirmRead(runtime: ActivityRuntime, actor: Viewer, row: Row, admission?: string) {
  const { eventId } = row;
  const [next, members] = await Promise.all([
    viewer(runtime, eventId, actor.userId),
    membersOf(runtime, eventId),
  ]);
  if (
    !admission ||
    next.role !== actor.role ||
    next.participant !== actor.participant ||
    next.onsite !== actor.onsite ||
    members.admissions.get(actor.userId) !== admission
  )
    throw expiredView();
  const current = await find(runtime.db, eventId, row.id);
  if (current.version !== row.version || current.open !== row.open) throw expiredView();
}
