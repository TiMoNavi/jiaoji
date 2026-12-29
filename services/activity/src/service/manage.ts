import { outbox } from "@jiaoji/db";
import type { Row, Snapshot, Transaction } from "./types";
import {
  ACTIVITY_LIMIT,
  outboxMessage,
  type CreateActivity,
  type UpdateActivity,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { membersOf, moduleOf, parse } from "./states";
import type { ActivityRuntime } from "./runtime";
import { appointedState, currentAppointments } from "./judges";
import { manager } from "./permissions";
import { change, checkDownstream, find, listRows, lockEvent, wire } from "./store";
import { activities } from "../db";
import { eq } from "drizzle-orm";
import { log } from "@jiaoji/service-kit";

function editedActivity(current: Row, input: UpdateActivity, members: Snapshot["members"]) {
  if (current.version !== input.version) {
    throw new AppError("conflict", "这个板块刚被改过，请刷新后再试");
  }
  const module = moduleOf(current.kind);
  const config = input.config === undefined ? current.config : parse(module.config, input.config);
  const links = input.links ?? current.links;
  const relinked = JSON.stringify(links) !== JSON.stringify(current.links);
  if (relinked && module.linksLocked?.(current.state)) {
    throw new AppError("conflict", "里面已经有内容了，不能再换接入的板块");
  }
  module.checkChange?.(current.state, current.config, config, members);
  const next = {
    ...current,
    title: input.title ?? current.title,
    open: input.open ?? current.open,
    config,
    links,
    version: current.version + 1,
  };
  return { next, module };
}

export async function create(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  input: CreateActivity,
) {
  const actor = await manager(runtime, eventId, userId);
  const members = await membersOf(runtime, eventId);
  return change(runtime, eventId, actor, members, async (tx) => {
    await lockEvent(tx, eventId);
    const existing = await listRows(tx, eventId);
    if (existing.length >= ACTIVITY_LIMIT) {
      throw new AppError("conflict", `一场活动最多开 ${ACTIVITY_LIMIT} 个板块`);
    }
    const module = moduleOf(input.kind);
    const config = parse(module.config, input.config ?? module.defaultConfig());
    const links = input.links ?? {};
    wire(module, config, links, existing);
    const initial = { kind: module.kind, config, state: module.initialState() };
    const [row] = await tx
      .insert(activities)
      .values({
        eventId,
        kind: module.kind,
        kindVersion: module.version,
        title: input.title ?? module.title,
        open: input.open ?? true,
        config,
        links,
        state: appointedState(initial, members.admissions),
      })
      .returning();
    return row!;
  });
}

async function syncConfiguration(
  tx: Transaction,
  current: Row,
  next: Row,
  members: Snapshot["members"],
  now: Date,
) {
  const edit = moduleOf(current.kind).onEdit;
  if (!edit) return;
  const { state, notification } = edit({
    state: current.state,
    before: current,
    after: next,
    version: next.version,
    members: members.roles,
  });
  next.state = state;
  if (!notification?.recipients.length) return;
  const message = outboxMessage("notification.requested", next.eventId, {
    event_id: next.eventId,
    kind: notification.kind,
    target_id: next.id,
    version: next.version,
    recipient_ids: notification.recipients,
    occurred_at: now.toISOString(),
  });
  await tx.insert(outbox).values(message);
}

export async function update(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  input: UpdateActivity,
) {
  const { clock } = runtime;

  const actor = await manager(runtime, eventId, userId);
  const members = await membersOf(runtime, eventId);
  return change(runtime, eventId, actor, members, async (tx) => {
    await lockEvent(tx, eventId);
    const stored = await find(tx, eventId, id, true);
    const current = currentAppointments(stored, members.admissions);
    const { next, module } = editedActivity(current, input, members);
    const { links, config } = next;
    const rows = (await listRows(tx, eventId)).map((row) => (row.id === current.id ? next : row));
    wire(module, config, links, rows);
    checkDownstream(rows);
    const now = clock();
    await syncConfiguration(tx, current, next, members, now);
    const state = appointedState(next, members.admissions);
    await tx
      .update(activities)
      .set({
        title: next.title,
        open: next.open,
        config,
        links,
        version: next.version,
        state: state === stored.state ? undefined : state,
        updatedAt: now,
      })
      .where(eq(activities.id, id));
    return { ...next, state };
  });
}

export async function remove(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
) {
  const { db, files } = runtime;

  await manager(runtime, eventId, userId);
  await db.transaction(async (tx) => {
    await lockEvent(tx, eventId);
    const current = await find(tx, eventId, id, true);
    const user = (await listRows(tx, eventId)).find((row) =>
      Object.values(row.links).includes(current.id),
    );
    if (user) throw new AppError("conflict", `“${user.title}”接着这个板块，先断开再删`);
    await tx.delete(activities).where(eq(activities.id, id));
  });
  // 板块没了，附件跟着删。删不掉只记日志：没有板块就拿不到下载地址
  await files?.removeScope({ scope: id }).catch((error: unknown) => {
    log("warn", "板块附件没有删掉", { activity: id, error });
  });
}
