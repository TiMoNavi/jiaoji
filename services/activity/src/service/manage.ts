import { outbox } from "@jiaoji/db";
import { noticeBatches, openingNotice } from "../update-notice";
import { recordActivityChange } from "./updates";
import { initialOpening } from "./block-policy";
import type { Row, Snapshot, Transaction } from "./types";
import {
  ACTIVITY_LIMIT,
  blockDefinition,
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
import { asc, eq } from "drizzle-orm";
import { isUpcoming } from "../opening";
import { notFound } from "./permissions";
import { log } from "@jiaoji/service-kit";

function editedActivity(current: Row, input: UpdateActivity, members: Snapshot["members"]) {
  if (current.version !== input.version) {
    throw new AppError("conflict", "这个板块刚被改过，请刷新后再试");
  }
  const module = moduleOf(current.kind);
  const config =
    input.config === undefined
      ? current.config
      : parse(
          module.config,
          module.mergeSettings ? module.mergeSettings(current.config, input.config) : input.config,
        );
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
        open: initialOpening(blockDefinition(module.kind).engine, input.open),
        config,
        links,
        state: appointedState(initial, members.admissions),
      })
      .returning();
    await recordActivityChange(tx, row!);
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
  const edited = edit?.({
    state: current.state,
    before: current,
    after: next,
    version: next.version,
    members: members.roles,
  });
  if (edited) next.state = edited.state;
  // 实例只提出开放请求。接收人、正文和目标都由平台决定，板块不能自行指定。
  const notification = openingNotice(current, next, members.roles, now) ?? edited?.notification;
  if (!notification?.recipients.length) return;
  if (!blockDefinition(moduleOf(current.kind).kind).notifications.includes(notification.kind))
    throw new AppError("validation_failed", "此板块没有登记这类通知");
  await tx.insert(outbox).values(noticeBatches(next, notification, now));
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
    await recordActivityChange(tx, next);
    return { ...next, state };
  });
}

async function detachUsers(tx: Transaction, source: Row, snapshot: Snapshot, now: Date) {
  for (const stored of snapshot.rows) {
    if (!Object.values(stored.links).includes(source.id)) continue;
    const row = currentAppointments(stored, snapshot.members.admissions);
    const module = moduleOf(row.kind);
    if (!module.detach) throw new AppError("conflict", `“${row.title}”接着这个板块，先断开再删`);
    const change = module.detach(row, source, snapshot);
    wire(module, change.config, change.links, snapshot.rows);
    // 暂停中的参赛名单不会因为失去来源而再次公开。
    const open = row.open && source.open && !isUpcoming(source.config, now);
    await tx
      .update(activities)
      .set({ ...change, open, version: row.version + 1, updatedAt: now })
      .where(eq(activities.id, row.id));
    await recordActivityChange(tx, row);
  }
}

export async function remove(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
) {
  const { db, files } = runtime;

  const actor = await manager(runtime, eventId, userId);
  const members = await membersOf(runtime, eventId);
  await db.transaction(async (tx) => {
    await lockEvent(tx, eventId);
    // 和撤下内容按同一顺序加锁，保存最新票分后再删除来源。
    const rows = await tx
      .select()
      .from(activities)
      .where(eq(activities.eventId, eventId))
      .orderBy(asc(activities.id))
      .for("update");
    const current = rows.find((row) => row.id === id.toLowerCase());
    if (!current) throw notFound();
    await detachUsers(tx, current, { rows, members, actor }, runtime.clock());
    await tx.delete(activities).where(eq(activities.id, id));
    await recordActivityChange(tx, current);
  });
  // 板块没了，附件跟着删。删不掉只记日志：没有板块就拿不到下载地址
  await files?.removeScope({ scope: id }).catch((error: unknown) => {
    log("warn", "板块附件没有删掉", { activity: id, error });
  });
}
