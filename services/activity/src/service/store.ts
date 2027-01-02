import type { Row, Snapshot, Transaction, Viewer } from "./types";
import { and, asc, eq, sql } from "drizzle-orm";
import type { ActivityRuntime } from "./runtime";
import { membersOf, moduleOf, present } from "./states";
import { authority, confirmViewer, type Authority, type Participants } from "./authority";
import { lockEvent, type Db } from "@jiaoji/db";
import { activities } from "../db";
import { MODULES } from "../registry";
import { notFound } from "./permissions";
import type { AnyModule } from "../framework";
import { AppError } from "@jiaoji/server";

export { lockEvent };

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
    if (current.event?.status === "cancelled")
      throw new AppError("conflict", "活动已取消，不能再操作现场板块");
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

function appointments() {
  const { kind, state } = activities;
  const cases = Object.values(MODULES).flatMap((module) => {
    if (!module.setupMembership) return [];
    const { assignments, snapshot } = module.setupMembership;
    return [
      sql`when ${module.kind} then jsonb_build_object(
      ${assignments}::text, ${state}->${assignments}::text,
      ${snapshot}::text, (${state}->>${snapshot}::text) is not null
    )`,
    ];
  });
  return cases.length
    ? sql<unknown>`case ${kind} ${sql.join(cases, sql` `)} end`
    : sql<unknown>`null`;
}

/** 只为入口和授权核对配置。需要复核任命时也不读取口令、评分、选票等参与记录。 */
export function listSettings(db: Pick<Db, "select">, eventId: string, verifyAppointments = false) {
  const { id, kind, version, config, open, links } = activities;
  return db
    .select({
      id,
      kind,
      version,
      config,
      open,
      links,
      state: verifyAppointments ? appointments() : sql<unknown>`null`,
    })
    .from(activities)
    .where(eq(activities.eventId, eventId))
    .orderBy(asc(activities.createdAt), asc(activities.id));
}

export const listRows = (tx: Pick<Db, "select"> | Transaction, eventId: string) =>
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
  others: Pick<Row, "id" | "kind" | "config">[],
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
