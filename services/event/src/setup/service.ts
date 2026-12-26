import { eq } from "drizzle-orm";
import type { ActivityPresetStatus, EventCreate } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { events } from "../db";
import { notFound, requireManager } from "../service/access";
import { memberOf } from "../service/members";
import { present } from "../service/presentation";
import type { EventRuntime } from "../service/runtime";
import type { EventRow } from "../service/types";
import { recommendations } from "./definitions";
import { reserveCopy, reserveTemplate, templateOf } from "./reservation";

const pending = () => new AppError("conflict", "活动设置还没有完成，请创建者接着完成草稿");
const unavailable = () => new AppError("unavailable", "暂时无法核对板块配置，请稍后重试");

async function rowOf(runtime: EventRuntime, eventId: string) {
  const [row] = await runtime.db.select().from(events).where(eq(events.id, eventId));
  if (!row) throw notFound();
  return row;
}

function inputFor(row: EventRow, userId: string) {
  return { event_id: row.id, user_id: userId, template_id: templateOf(row) };
}

async function inspect(runtime: EventRuntime, row: EventRow, userId: string) {
  if (!runtime.activities) throw unavailable();
  try {
    return await runtime.activities.presetStatus(inputFor(row, userId));
  } catch {
    throw unavailable();
  }
}

export async function setup(runtime: EventRuntime, userId: string, eventId: string) {
  await requireManager(runtime.signups, userId, eventId);
  const row = await rowOf(runtime, eventId);
  const status = await inspect(runtime, row, userId);
  return {
    ...status,
    state: row.setupPending ? "pending" : "ready",
    template_id: templateOf(row),
    defaults: recommendations(templateOf(row)),
  };
}

export async function checkSetup(runtime: EventRuntime, userId: string, eventId: string) {
  const row = await rowOf(runtime, eventId);
  if (row.status === "published" || !row.templateId) return;
  if (row.setupPending) throw pending();
  const { issues } = await inspect(runtime, row, userId);
  if (issues.length)
    throw new AppError("conflict", issues[0]!.message + "，也可以先关闭对应板块", { issues });
}

async function initialize(runtime: EventRuntime, row: EventRow, retry: boolean) {
  const { activities, signups } = runtime;
  const userId = row.createdBy;
  const input = inputFor(row, userId);
  if (!activities) throw unavailable();
  if (!retry || !(await memberOf(signups, row.id, userId))) {
    await signups.found({ event_id: row.id, user_id: userId });
  }
  const existing: ActivityPresetStatus | undefined = retry
    ? await inspect(runtime, row, userId)
    : undefined;
  if (!existing?.activities.length) {
    if (row.setupSourceId)
      await activities.copyConfiguration({ ...input, source_event_id: row.setupSourceId });
    else await activities.applyPreset(input);
  }
  if (row.setupSourceId) {
    if (!runtime.rosters.copyRegistrationForm) throw unavailable();
    await runtime.rosters.copyRegistrationForm({
      source_event_id: row.setupSourceId,
      event_id: row.id,
      user_id: userId,
    });
  }
}

async function finish(runtime: EventRuntime, work: { row: EventRow; retry: boolean }) {
  const { row, retry } = work;
  if (!row.setupPending) return present(runtime.signups, row, row.createdBy);
  try {
    await initialize(runtime, row, retry);
  } catch (error) {
    if (
      error instanceof AppError &&
      ["forbidden", "not_found", "conflict", "validation_failed"].includes(error.code)
    )
      throw error;
    throw new AppError("unavailable", "原草稿已保留，请用同一个操作编号重试，或打开草稿接着完成", {
      event_id: row.id,
    });
  }
  const [completed] = await runtime.db
    .update(events)
    .set({ setupPending: false })
    .where(eq(events.id, row.id))
    .returning();
  if (!completed) throw notFound();
  return present(runtime.signups, completed, row.createdBy);
}

export async function createFromTemplate(
  runtime: EventRuntime,
  userId: string,
  input: EventCreate,
) {
  const work = await runtime.db.transaction((tx) => reserveTemplate(tx, userId, input));
  return finish(runtime, work);
}

export async function duplicate(
  runtime: EventRuntime,
  userId: string,
  eventId: string,
  request?: string,
) {
  await requireManager(runtime.signups, userId, eventId, "own");
  const work = await runtime.db.transaction((tx) => reserveCopy(tx, userId, eventId, request));
  return finish(runtime, work);
}

export async function resume(runtime: EventRuntime, userId: string, eventId: string) {
  const row = await rowOf(runtime, eventId);
  if (row.createdBy !== userId) {
    await requireManager(runtime.signups, userId, eventId, "own");
    throw notFound();
  }
  if (row.status !== "draft" || !row.templateId)
    throw new AppError("conflict", "请打开使用模板或复制生成的草稿");
  if (row.setupSourceId) await requireManager(runtime.signups, userId, row.setupSourceId, "own");
  return finish(runtime, { row, retry: true });
}
