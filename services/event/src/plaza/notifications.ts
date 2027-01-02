import { and, eq, isNull, ne } from "drizzle-orm";
import { outbox } from "@jiaoji/db";
import { changeAvailable } from "../service/changes";
import { reminderAvailable } from "../retention/available";
import {
  originalWidgetId,
  isExportReminder,
  outboxMessage,
  type NotificationTarget,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { eventPostReports as reports, eventPosts as posts, events } from "../db";
import { access } from "./access";
import type { PlazaRuntime } from "./runtime";
import type { PostRow, PostTransaction, ReportRow } from "./types";

export async function announce(tx: PostTransaction, row: PostRow) {
  if (row.kind !== "announcement") return;
  await tx.insert(outbox).values(
    outboxMessage("notification.requested", row.id, {
      event_id: row.eventId,
      kind: "announcement",
      recipient_ids: "active",
      target_id: row.id,
      version: row.version,
      occurred_at: (row.editedAt ?? row.createdAt).toISOString(),
    }),
  );
}

export async function sendDecisions(tx: PostTransaction, rows: ReportRow[]) {
  const messages = rows.map((row) =>
    outboxMessage("notification.requested", row.id, {
      kind: "report_result",
      event_id: row.eventId,
      target_id: row.id,
      recipient_ids: [row.reporterId],
      version: row.version,
      occurred_at: row.resolvedAt!.toISOString(),
    }),
  );
  await tx.insert(outbox).values(messages);
}

type Query = NotificationTarget & { user_id: string };
type Target = { available: boolean; instance_id?: string };
const unavailable: Target = { available: false };
function allowed(instanceId: string): Target {
  return instanceId === originalWidgetId("plaza")
    ? { available: true }
    : { available: true, instance_id: instanceId };
}

async function canOpenReport(runtime: PlazaRuntime, target: Query) {
  const records = await runtime.db
    .select({ instanceId: reports.instanceId })
    .from(reports)
    .where(
      and(
        eq(reports.eventId, target.event_id),
        eq(reports.id, target.target_id),
        eq(reports.reporterId, target.user_id),
        eq(reports.version, target.version),
        ne(reports.status, "pending"),
      ),
    );
  if (!records[0]) return unavailable;
  await access(
    { ...runtime, instanceId: records[0].instanceId },
    target.event_id,
    target.user_id,
    "reports",
  );
  return allowed(records[0].instanceId);
}

async function canOpenAnnouncement(runtime: PlazaRuntime, target: Query) {
  if (target.event_id === target.target_id) {
    await access(runtime, target.event_id, target.user_id, "home");
    const [row] = await runtime.db
      .select({ text: events.announcement })
      .from(events)
      .where(
        and(
          eq(events.id, target.event_id),
          eq(events.status, "published"),
          eq(events.announcementRevision, target.version),
        ),
      );
    return { available: !!row?.text.trim() };
  }
  const records = await runtime.db
    .select({ instanceId: posts.instanceId })
    .from(posts)
    .where(
      and(
        eq(posts.eventId, target.event_id),
        eq(posts.id, target.target_id),
        eq(posts.kind, "announcement"),
        eq(posts.version, target.version),
        isNull(posts.hiddenAt),
      ),
    );
  if (!records[0]) return unavailable;
  await access({ ...runtime, instanceId: records[0].instanceId }, target.event_id, target.user_id);
  return allowed(records[0].instanceId);
}

/** B18 只需要知道此时本人能否打开这一版目标，无需读取正文或处理理由。 */
export async function notificationTarget(runtime: PlazaRuntime, target: Query): Promise<Target> {
  try {
    if (target.kind === "event_change" || target.kind === "event_cancelled")
      return { available: await changeAvailable(runtime, target) };
    if (isExportReminder(target.kind))
      return { available: await reminderAvailable(runtime, target) };
    if (target.kind === "report_result") return await canOpenReport(runtime, target);
    if (target.kind === "announcement") return await canOpenAnnouncement(runtime, target);
    return unavailable;
  } catch (error) {
    if (error instanceof AppError && (error.code === "not_found" || error.code === "forbidden"))
      return unavailable;
    throw error;
  }
}

export async function notificationAvailable(
  runtime: PlazaRuntime,
  target: Query,
): Promise<boolean> {
  return (await notificationTarget(runtime, target)).available;
}
