import type { Db } from "@jiaoji/db";
import type { NotificationPage, NotificationSummary } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { EventTx } from "@jiaoji/service-kit";
import { and, count, desc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { access, describe, now, resolveTarget, type NotifySources } from "./access";
import { notifications } from "./db";
import { flushDelivery } from "./deliver";

export type { NotifySources } from "./access";

interface PageOptions {
  cursor?: string;
  limit?: number;
}

function inbox(userId: string, eventId: string) {
  return and(eq(notifications.recipientId, userId), eq(notifications.eventId, eventId));
}

const missing = () => new AppError("not_found", "找不到这条通知，请返回通知列表刷新。");

async function owned(db: Pick<Db, "select">, userId: string, eventId: string, id: string) {
  const [row] = await db
    .select()
    .from(notifications)
    .where(and(inbox(userId, eventId), eq(notifications.id, id)));
  if (!row) throw missing();
  return row;
}

async function history(
  tx: EventTx,
  userId: string,
  eventId: string,
  options: PageOptions,
  active: boolean,
): Promise<NotificationPage> {
  const { cursor, limit = 20 } = options;
  const scope = inbox(userId, eventId);
  const before = cursor ? await owned(tx, userId, eventId, cursor) : null;
  const older = before
    ? or(
        lt(notifications.occurredAt, before.occurredAt),
        and(eq(notifications.occurredAt, before.occurredAt), lt(notifications.id, before.id)),
      )
    : undefined;
  const rows = await tx
    .select()
    .from(notifications)
    .where(and(scope, older))
    .orderBy(desc(notifications.occurredAt), desc(notifications.id))
    .limit(limit + 1);
  const [unread] = await tx
    .select({ total: count() })
    .from(notifications)
    .where(and(scope, isNull(notifications.readAt)));
  return {
    unread_count: unread!.total,
    items: rows.slice(0, limit).map((row) => describe(row, active)),
    next_cursor: rows.length > limit ? rows[limit - 1]!.id : null,
  };
}

async function mark(db: Db, userId: string, eventId: string, id: string, at: Date) {
  const rows = await db
    .update(notifications)
    .set({ readAt: sql`coalesce(${notifications.readAt},${at.toISOString()}::timestamptz)` })
    .where(and(inbox(userId, eventId), eq(notifications.id, id)))
    .returning({ id: notifications.id });
  if (!rows.length) throw missing();
}

export function createNotifyService(db: Db, sources: NotifySources) {
  async function page(userId: string, eventId: string, options: PageOptions = {}) {
    const status = await access(sources, userId, eventId);
    if (status === "expired") throw new AppError("not_found", "活动已失效，请返回活动列表。");
    if (status === "forbidden")
      throw new AppError("forbidden", "你无权查看这场活动的通知，请联系主办方。");
    return db.transaction((tx) => history(tx, userId, eventId, options, status === "active"), {
      isolationLevel: "repeatable read",
      accessMode: "read only",
    });
  }
  async function summary(userId: string, eventId: string): Promise<NotificationSummary> {
    const { unread_count, items } = await page(userId, eventId, { limit: 2 });
    return { unread_count, items };
  }
  async function open(userId: string, eventId: string, id: string) {
    const row = await owned(db, userId, eventId, id);
    return resolveTarget(sources, row);
  }
  async function readAll(userId: string, eventId: string) {
    await db
      .update(notifications)
      .set({ readAt: now(sources) })
      .where(and(inbox(userId, eventId), isNull(notifications.readAt)));
  }
  return {
    page,
    summary,
    open,
    readAll,
    read: (userId: string, eventId: string, id: string) =>
      mark(db, userId, eventId, id, now(sources)),
    flush: () => flushDelivery(db, sources),
  };
}
