import type { Row, Snapshot, Transaction, Viewer } from "./types";
import { and, asc, eq, sql } from "drizzle-orm";
import type { ActivityRuntime } from "./runtime";
import { membersOf, moduleOf, present } from "./states";
import { authority, confirmViewer, type Authority, type Participants } from "./authority";
import type { Db } from "@jiaoji/db";
import { activities } from "../db";
import { notFound } from "./permissions";
import type { AnyModule } from "../framework";
import { AppError } from "@jiaoji/server";

/** 同一场的板块增删改排队，数量上限和接线检查才作数 */
export const lockEvent = (tx: Transaction, eventId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${eventId.toLowerCase()}))`);

export async function withEventLock<T>(
  runtime: ActivityRuntime,
  eventId: string,
  before: Participants,
  work: (tx: Transaction, current: Authority) => Promise<T>,
) {
  const legacy = runtime.events.lockedGate ? undefined : await authority(runtime, eventId, before);
  return runtime.db.transaction(async (tx) => {
    await lockEvent(tx, eventId);
    const current = legacy ?? (await authority(runtime, eventId, before, tx));
    return work(tx, current);
  });
}

/** 先固定请求人原先的身份；只有锁内核准的成员和板块用于计算、保存和返回。 */
export async function change(
  runtime: ActivityRuntime,
  eventId: string,
  actor: Viewer,
  work: (tx: Transaction, current: Authority, prior: Snapshot["members"]) => Promise<Row>,
) {
  const before = { actor, members: await membersOf(runtime, eventId) };
  const { row, snapshot } = await withEventLock(runtime, eventId, before, async (tx, current) => {
    const row = await work(tx, current, before.members);
    const rows = await listRows(tx, eventId);
    const snapshot = { actor: current.actor, rows, members: current.members };
    return { row, snapshot };
  });
  const result = await present(runtime, row, snapshot);
  await confirmViewer(runtime, eventId, snapshot);
  return result;
}

export const listRows = (tx: Db | Transaction, eventId: string) =>
  tx
    .select()
    .from(activities)
    .where(eq(activities.eventId, eventId))
    .orderBy(asc(activities.createdAt), asc(activities.id));

export async function find(tx: Db | Transaction, eventId: string, id: string, lock = false) {
  const query = tx
    .select()
    .from(activities)
    .where(and(eq(activities.id, id), eq(activities.eventId, eventId)));
  const [row] = lock ? await query.for("update") : await query;
  if (!row) throw notFound();
  return row;
}

/** 检查接线：上游在同一场活动里，并且提供这里要的东西 */
export function wire(
  module: AnyModule,
  config: unknown,
  links: Record<string, string>,
  others: Row[],
) {
  const upstream: Record<string, { kind: string; config: unknown }> = {};
  for (const [slot, id] of Object.entries(links)) {
    const wanted = module.needs[slot];
    const source = others.find((other) => other.id === id);
    if (!wanted || !source || !moduleOf(source.kind).provides.includes(wanted)) {
      throw new AppError("validation_failed", "这个板块不能这样接入");
    }
    upstream[slot] = source;
  }
  module.validate?.(config, upstream);
}

/** 改了上游的配置后，接着它的板块也要仍然成立（例如删掉了分场签到指向的环节） */
export function checkDownstream(rows: Row[]) {
  for (const row of rows) {
    if (Object.keys(row.links).length) wire(moduleOf(row.kind), row.config, row.links, rows);
  }
}
