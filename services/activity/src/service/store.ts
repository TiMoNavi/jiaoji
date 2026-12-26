import type { Row, Snapshot, Transaction, Viewer } from "./types";
import { and, asc, eq, sql } from "drizzle-orm";
import type { ActivityRuntime } from "./runtime";
import { moduleOf, present } from "./states";
import type { Db } from "@jiaoji/db";
import { activities } from "../db";
import { notFound } from "./permissions";
import type { AnyModule } from "../framework";
import { AppError } from "@jiaoji/server";

/** 同一场的板块增删改排队，数量上限和接线检查才作数 */
export const lockEvent = (tx: Transaction, eventId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${eventId.toLowerCase()}))`);

/** 事务里改完，带着当时的快照出来，再按访问者算视图 */
export async function change(
  runtime: ActivityRuntime,
  eventId: string,
  actor: Viewer,
  members: Snapshot["members"],
  work: (tx: Transaction) => Promise<Row>,
) {
  const { db } = runtime;

  const { row, snapshot } = await db.transaction(async (tx) => {
    const row = await work(tx);
    const rows = await listRows(tx, eventId);
    const snapshot = { actor, rows, members };
    return { row, snapshot };
  });
  return present(runtime, row, snapshot);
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
