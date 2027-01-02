import type { ActivityRuntime } from "./runtime";
import { feedbackSections } from "../feedback";
import type { ActivityList, ReportSection, ReportTable } from "@jiaoji/schema";
import {
  assertBeforeEnd,
  assertOpen,
  assertRunning,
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
): Promise<ActivityList> {
  const { db } = runtime;

  const actor = await viewer(runtime, eventId, userId);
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
  const counts = new Map<string, number>();
  for (const row of snapshot.rows) {
    const module = moduleOf(row.kind);
    if (!module.report) continue;
    // 同一种板块开了几个时，表名带上序号
    const nth = (counts.get(row.kind) ?? 0) + 1;
    counts.set(row.kind, nth);
    const title = nth > 1 ? `${module.title} ${nth}` : module.title;
    const { metrics, table } = await module.report(await context(runtime, row, snapshot));
    sections.push({ title, metrics });
    if (table) tables.push({ name: title, ...table });
  }
  sections.push(...(await feedbackSections(runtime, userId, eventId)));
  return { sections, tables };
}

export async function query(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  name: string,
) {
  const { db } = runtime;

  const actor = await viewer(runtime, eventId, userId);
  const members = await membersOf(runtime, eventId);
  const { row, snapshot } = await db.transaction(async (tx) => {
    const row = await find(tx, eventId, id);
    return { row, snapshot: { actor, members, rows: await listRows(tx, eventId) } };
  });
  const queries = moduleOf(row.kind).queries ?? {};
  const query = Object.hasOwn(queries, name) ? queries[name] : undefined;
  if (!query) throw new AppError("not_found", "没有这个查询");
  if (!permits(query, snapshot.actor)) {
    throw new AppError("forbidden", "你不能查看这个");
  }
  if (query.liveOnly) assertOpen(row, actor, { whenClosed: "nobody" });
  const deadline = query.liveOnly ? await assertRunning(runtime, eventId, actor, true) : null;
  const execution = await context(runtime, row, snapshot);
  assertBeforeEnd(deadline, execution.now);
  return query.run(execution);
}
