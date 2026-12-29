import type { Db } from "@jiaoji/db";
import {
  ExportReminderKind,
  type NotificationItem,
  type NotificationPage,
  type IntroductionNotice,
  type InternalApi,
  type NOTIFY_INTERNAL,
  type NOTIFY_READ,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { EventTx } from "@jiaoji/service-kit";
import { and, count, desc, eq, inArray, notInArray, isNull, lt, or, sql } from "drizzle-orm";
import { access, describe, now, resolveTarget, type NotifySources } from "./access";
import { notifications } from "./db";
import { deliveryApi, flushDelivery } from "./deliver";
import {
  introductionPage,
  introductions,
  introductionWindow,
  noticeReference,
  openGroup,
  selectedGroup,
} from "./introductions";

export type { NotifySources } from "./access";

type Reads = InternalApi<typeof NOTIFY_INTERNAL & typeof NOTIFY_READ>;
type PageOptions = Parameters<Reads["page"]>[0];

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

// 同一场同时只存在一个导出窗口。先在事务外核对最新版本，再让列表和未读数共用同一可见范围。
async function currentReminder(db: Db, sources: NotifySources, userId: string, eventId: string) {
  const [latest] = await db
    .select()
    .from(notifications)
    .where(and(inbox(userId, eventId), inArray(notifications.kind, ExportReminderKind.options)))
    .orderBy(desc(notifications.version), desc(notifications.occurredAt))
    .limit(1);
  if (!latest) return;
  const answer = await resolveTarget(sources, latest);
  return answer.status === "available" ? latest.id : undefined;
}

function ordinaryScope(userId: string, eventId: string, reminderId?: string) {
  return and(
    inbox(userId, eventId),
    or(
      notInArray(notifications.kind, [...ExportReminderKind.options, "introduction"]),
      reminderId ? eq(notifications.id, reminderId) : undefined,
    ),
  );
}

async function history(tx: EventTx, options: PageOptions, active: boolean, reminderId?: string) {
  const { user_id: userId, event_id: eventId, cursor, limit = 20 } = options;
  const scope = ordinaryScope(userId, eventId, reminderId);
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
    unread: unread!.total,
    items: rows.map((row) => describe(row, active)),
    requests: active ? await introductions(tx, userId, eventId) : [],
    before: before ? describe(before, active) : undefined,
    limit,
  };
}

function newest(a: NotificationItem, b: NotificationItem) {
  const time = Date.parse(b.occurred_at) - Date.parse(a.occurred_at);
  return time || (a.id === b.id ? 0 : a.id > b.id ? -1 : 1);
}

function combine(
  snapshot: Awaited<ReturnType<typeof history>>,
  confirmed: IntroductionNotice[],
  duration: number,
): NotificationPage {
  const { before, items, limit, requests, unread } = snapshot;
  const groups = introductionPage(confirmed, requests, duration, before?.id);
  for (const item of groups.items) if (!before || newest(item, before) > 0) items.push(item);
  items.sort(newest);
  return {
    unread_count: unread + groups.unread,
    items: items.slice(0, limit),
    next_cursor: items.length > limit ? items[limit - 1]!.id : null,
  };
}

async function mark(db: Db, userId: string, eventId: string, ids: string[], at: Date) {
  const rows = await db
    .update(notifications)
    .set({ readAt: sql`coalesce(${notifications.readAt},${at.toISOString()}::timestamptz)` })
    .where(and(inbox(userId, eventId), inArray(notifications.id, ids)))
    .returning({ id: notifications.id });
  if (!rows.length) throw missing();
}

async function loadPage(db: Db, sources: NotifySources, options: PageOptions, duration: number) {
  const { user_id: userId, event_id: eventId } = options;
  const status = await access(sources, userId, eventId);
  if (status === "expired") throw new AppError("not_found", "活动已失效，请返回活动列表。");
  if (status === "forbidden")
    throw new AppError("forbidden", "你无权查看这场活动的通知，请联系主办方。");
  const active = status === "active";
  const reminderId = active ? await currentReminder(db, sources, userId, eventId) : undefined;
  const snapshot = await db.transaction((tx) => history(tx, options, active, reminderId), {
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
  return combine(snapshot, options.confirmed, duration);
}

async function selection(
  db: Db,
  sources: NotifySources,
  userId: string,
  eventId: string,
  id: string,
) {
  return selectedGroup(db, await owned(db, userId, eventId, id), introductionWindow(sources));
}

function readApi(db: Db, sources: NotifySources): Reads {
  const duration = introductionWindow(sources);
  const page = (input: PageOptions) => loadPage(db, sources, input, duration);
  return {
    async targets({ user_id, event_id, id }) {
      // 不在场时不向入口透露任何申请编号。最终读取仍须另查本人归属和权限。
      if ((await access(sources, user_id, event_id)) !== "active") return { targets: [] };
      const rows = id
        ? await selection(db, sources, user_id, event_id, id)
        : await introductions(db, user_id, event_id);
      const targets = rows.flatMap((row) => noticeReference(row) ?? []);
      return { targets };
    },
    page,
    async summary({ user_id, event_id, confirmed = [] }) {
      const { unread_count, items } = await page({ user_id, event_id, confirmed, limit: 2 });
      return { unread_count, items };
    },
    async open({ user_id, event_id, id, confirmed }) {
      const rows = await selection(db, sources, user_id, event_id, id);
      return openGroup(sources, rows, confirmed);
    },
  };
}

export function createNotifyService(db: Db, sources: NotifySources) {
  return {
    internal: { ...readApi(db, sources), ...deliveryApi(db, sources) },
    async readAll(userId: string, eventId: string) {
      await db
        .update(notifications)
        .set({ readAt: now(sources) })
        .where(and(inbox(userId, eventId), isNull(notifications.readAt)));
    },
    async read(userId: string, eventId: string, id: string) {
      const group = await selection(db, sources, userId, eventId, id);
      const ids = group.map((row) => row.id);
      await mark(db, userId, eventId, ids, now(sources));
    },
    flush: () => flushDelivery(db, sources),
  };
}
