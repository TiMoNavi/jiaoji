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
import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  notInArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { access, decisionWindow, describe, now, resolveTarget, type NotifySources } from "./access";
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

async function owned(
  db: Pick<Db, "select">,
  userId: string,
  eventId: string,
  id: string,
  scope?: SQL,
) {
  const [row] = await db
    .select()
    .from(notifications)
    .where(and(inbox(userId, eventId), eq(notifications.id, id), scope));
  if (!row) throw missing();
  return row;
}

// 取消和导出窗口都只可能有一个有效版本。先在事务外复核，再让列表和未读数共用同一范围。
async function verifiedLatest(db: Db, sources: NotifySources, scope: SQL) {
  const [latest] = await db
    .select()
    .from(notifications)
    .where(scope)
    .orderBy(desc(notifications.version), desc(notifications.occurredAt))
    .limit(1);
  if (!latest) return;
  const answer = await resolveTarget(sources, latest);
  return answer.status === "available" ? latest.id : undefined;
}

function decisionScope(window: ReturnType<typeof decisionWindow>, active: boolean) {
  const other = notInArray(notifications.kind, ["approval", "waitlist_promoted"]);
  if (!window) return other;
  // 已读审批是本人的历史记录。重新入场后可保留，但不复用旧决定打开新报名。
  const history = active
    ? and(eq(notifications.kind, "approval"), isNotNull(notifications.readAt))
    : undefined;
  return or(
    other,
    history,
    and(
      gte(notifications.version, window.first),
      window.since ? gte(notifications.occurredAt, window.since) : undefined,
    ),
  );
}

async function visibleInbox(db: Db, sources: NotifySources, userId: string, eventId: string) {
  const viewer = await access(sources, userId, eventId);
  if (viewer.status === "expired") throw new AppError("not_found", "活动已失效，请返回活动列表。");
  if (!("member" in viewer))
    throw new AppError("forbidden", "你无权查看这场活动的通知，请联系主办方。");
  const mine = inbox(userId, eventId);
  if (viewer.status === "cancelled") {
    const scope = and(
      mine,
      eq(notifications.kind, "event_cancelled"),
      eq(notifications.targetId, eventId),
    )!;
    const id = await verifiedLatest(db, sources, scope);
    return {
      status: viewer.status,
      where: id ? and(scope, eq(notifications.id, id))! : sql`false`,
    };
  }
  const { status, joinedAt } = viewer;
  const since = joinedAt
    ? or(
        notInArray(notifications.kind, ["event_change", "announcement"]),
        gte(notifications.occurredAt, joinedAt),
      )
    : undefined;
  const promoted =
    joinedAt && viewer.member.role === "member"
      ? eq(notifications.occurredAt, joinedAt)
      : undefined;
  const where = and(
    mine,
    since,
    decisionScope(decisionWindow(viewer.member), status === "active"),
    ne(notifications.kind, "event_cancelled"),
    or(ne(notifications.kind, "waitlist_promoted"), promoted),
    status === "inactive" ? ne(notifications.kind, "event_change") : undefined,
  )!;
  return { status, where };
}

type Inbox = Awaited<ReturnType<typeof visibleInbox>>;

function ordinaryScope(visible: Inbox, reminderId?: string) {
  return and(
    visible.where,
    or(
      notInArray(notifications.kind, [...ExportReminderKind.options, "introduction"]),
      reminderId ? eq(notifications.id, reminderId) : undefined,
    ),
  );
}

async function history(tx: EventTx, options: PageOptions, visible: Inbox, reminderId?: string) {
  const { user_id: userId, event_id: eventId, cursor, limit = 20 } = options;
  const scope = ordinaryScope(visible, reminderId);
  const before = cursor ? await owned(tx, userId, eventId, cursor, visible.where) : null;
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
    items: rows.map((row) => describe(row, visible.status !== "inactive")),
    requests: visible.status === "active" ? await introductions(tx, userId, eventId) : [],
    before: before ? describe(before, visible.status !== "inactive") : undefined,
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

async function mark(db: Db, visible: Inbox, ids: string[], at: Date) {
  const rows = await db
    .update(notifications)
    .set({ readAt: sql`coalesce(${notifications.readAt},${at.toISOString()}::timestamptz)` })
    .where(and(visible.where, inArray(notifications.id, ids)))
    .returning({ id: notifications.id });
  if (!rows.length) throw missing();
}

async function loadPage(db: Db, sources: NotifySources, options: PageOptions, duration: number) {
  const { user_id: userId, event_id: eventId } = options;
  const visible = await visibleInbox(db, sources, userId, eventId);
  const reminder = and(visible.where, inArray(notifications.kind, ExportReminderKind.options))!;
  const reminderId =
    visible.status === "active" ? await verifiedLatest(db, sources, reminder) : undefined;
  const snapshot = await db.transaction((tx) => history(tx, options, visible, reminderId), {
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
      const viewer = await access(sources, user_id, event_id);
      if (viewer.status !== "active") return { targets: [] };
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
      const visible = await visibleInbox(db, sources, userId, eventId);
      await db
        .update(notifications)
        .set({ readAt: now(sources) })
        .where(and(visible.where, isNull(notifications.readAt)));
    },
    async read(userId: string, eventId: string, id: string) {
      const group = await selection(db, sources, userId, eventId, id);
      const ids = group.map((row) => row.id);
      await mark(db, await visibleInbox(db, sources, userId, eventId), ids, now(sources));
    },
    flush: () => flushDelivery(db, sources),
  };
}
