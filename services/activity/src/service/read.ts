import type { ActivityRuntime } from "./runtime";
import { attendanceOverview } from "../attendance/boards";
import { feedbackSections } from "../feedback";
import { hasMemberPage } from "../opening";
import { assertConfigured, configuredRows } from "../presets/status";
import type { OnsiteQuery } from "../framework";
import type { Row, Snapshot, Viewer } from "./types";
import { confirmViewer, type Participants } from "./authority";
import type { ActivityList, OnsitePeople, ReportSection, ReportTable } from "@jiaoji/schema";
import {
  assertBeforeEnd,
  assertOpen,
  deadlineOf,
  readGate,
  manager,
  permits,
  viewer,
} from "./permissions";
import { context, membersOf, moduleOf, present, sameRoster } from "./states";
import { find, listRows, withEventLock } from "./store";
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
  const managing = actor.role === "organizer" && !purpose && members.admissions.has(userId);
  const event = managing ? undefined : await readGate(runtime, eventId);
  if (event?.status === "cancelled") throw new AppError("not_found", "活动已取消");
  const all = await listRows(db, eventId);
  const rows = managing
    ? all
    : configuredRows(all, event, members.admissions).filter((row) => hasMemberPage(row.kind));
  const snapshot = { actor, members, rows };
  const items = await Promise.all(rows.map((row) => present(runtime, row, snapshot)));
  await confirmViewer(runtime, eventId, snapshot);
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
    attendance.collect(row, title, metrics);
    sections.push({ title, metrics });
    if (table) tables.push({ name: title, ...table });
  }
  attendance.append(sections, tables);
  sections.push(...(await feedbackSections(runtime, userId, eventId)));
  await confirmViewer(runtime, eventId, snapshot);
  return { sections, tables };
}

function expiredView() {
  return new AppError("conflict", "内容或访问权限有变化，请刷新后再查看");
}

/** 读取昵称等耗时操作结束后才重新取场次和板块。给上游核验的也必须是同一次查询的完整配置。 */
async function latestView(runtime: ActivityRuntime, row: Row, before: Participants) {
  return withEventLock(runtime, row.eventId, before, async (tx, access) => {
    const rows = await listRows(tx, row.eventId);
    const current = rows.find((entry) => entry.id === row.id);
    if (
      !current ||
      current.kind !== row.kind ||
      current.version !== row.version ||
      current.open !== row.open
    )
      throw expiredView();
    assertConfigured(current, rows, access.event, access.members.admissions);
    return { ...access, rows, current };
  });
}

function checkOnsite(actor: Viewer, row: Row, query: OnsiteQuery<never, never>) {
  const action = moduleOf(row.kind).actions[query.targetsOf];
  if (!actor.onsite || !action || !permits(action, actor)) {
    throw new AppError("forbidden", "只有本场负责补签或确认任务的人能查看");
  }
  assertOpen(row, actor, action);
}

async function onsiteTargets(
  runtime: ActivityRuntime,
  row: Row,
  snapshot: Snapshot,
  query: OnsiteQuery<never, never>,
  end: number | null,
) {
  const { actor, members } = snapshot;
  if (!members.roles.has(actor.userId)) throw new AppError("not_found", "活动不存在");
  const current = await context(runtime, row, snapshot);
  if (actor.role !== "organizer") assertBeforeEnd(end, current.now);
  query.checkAvailability(current);
  return [...members.roles]
    .filter(([id, role]) => role === "member" && members.admissions.has(id))
    .map(([id]) => id)
    .filter((id) => query.includeSelf || id !== actor.userId);
}

async function onsitePeople(
  runtime: ActivityRuntime,
  actor: Viewer,
  row: Row,
  query: OnsiteQuery<never, never>,
): Promise<OnsitePeople> {
  checkOnsite(actor, row, query);
  const event = await readGate(runtime, row.eventId);
  const end = deadlineOf(event);
  const members = await membersOf(runtime, row.eventId);
  const before = { actor, members, rows: await listRows(runtime.db, row.eventId) };
  assertConfigured(row, before.rows, event, members.admissions);
  const ids = await onsiteTargets(runtime, row, before, query, end);
  const cards = await runtime.cards(ids);
  const latest = await latestView(runtime, row, before);
  if (!sameRoster(members, latest.members)) throw expiredView();
  checkOnsite(latest.actor, latest.current, query);
  const allowed = await onsiteTargets(
    runtime,
    latest.current,
    latest,
    query,
    deadlineOf(latest.event),
  );
  const references = query.references?.(latest.members.admissions);
  const items = allowed.flatMap((user_id) => {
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
  const actor = await viewer(runtime, eventId, userId);
  const row = await find(runtime.db, eventId, id);
  const queries = moduleOf(row.kind).queries ?? {};
  const query = Object.hasOwn(queries, name) ? queries[name] : undefined;
  if (!query) throw new AppError("not_found", "没有这个查询");
  if ("targetsOf" in query) return onsitePeople(runtime, actor, row, query);
  if (!permits(query, actor)) throw new AppError("forbidden", "你不能查看这个");
  if (query.versioned && row.version !== expectedVersion) throw expiredView();
  const members = await membersOf(runtime, eventId);
  const latest = await latestView(runtime, row, { actor, members });
  if (query.liveOnly) assertOpen(latest.current, latest.actor, { whenClosed: "nobody" });
  const execution = await context(runtime, latest.current, latest);
  if (query.liveOnly) assertBeforeEnd(deadlineOf(latest.event), execution.now);
  return query.run(execution);
}
