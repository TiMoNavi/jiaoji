import type { Db } from "@jiaoji/db";
import type { IntroductionNotice, NotificationItem, NotificationOpen } from "@jiaoji/schema";
import { and, asc, eq } from "drizzle-orm";
import { denied, describe, expired, resolveTarget, type NotifySources } from "./access";
import { notifications, type Notification } from "./db";

export function introductionWindow(sources: NotifySources) {
  const duration = sources.introductionWindowMs ?? 5 * 60_000;
  if (!Number.isSafeInteger(duration) || duration < 1)
    throw new Error("介绍通知合并时长应为正整数毫秒");
  return duration;
}

export function introductions(db: Pick<Db, "select">, userId: string, eventId: string) {
  return db
    .select()
    .from(notifications)
    .where(
      and(
        eq(notifications.recipientId, userId),
        eq(notifications.eventId, eventId),
        eq(notifications.kind, "introduction"),
      ),
    )
    .orderBy(asc(notifications.occurredAt), asc(notifications.id));
}

// 从第一次请求的实际时间起算，避免整点切断同一波请求，也不因持续来信而无限延长。
function groups(rows: Notification[], duration: number) {
  const result: Notification[][] = [];
  for (const row of rows) {
    const last = result.at(-1);
    if (last && row.occurredAt.getTime() - last[0]!.occurredAt.getTime() < duration) last.push(row);
    else result.push([row]);
  }
  return result;
}

export async function selectedGroup(db: Db, row: Notification, duration: number) {
  if (row.kind !== "introduction") return [row];
  const rows = await introductions(db, row.recipientId, row.eventId);
  for (const group of groups(rows, duration)) {
    const index = group.findIndex((entry) => entry.id === row.id);
    // 点开后又收到的请求，即便落在同一时间窗里，也不能一并标成已读。
    if (index !== -1) return group.slice(0, index + 1);
  }
  return [];
}

export function noticeReference(row: Notification): IntroductionNotice | undefined {
  const { kind, targetId, version } = row;
  if (kind === "introduction" || kind === "introduction_result")
    return { kind, target_id: targetId, version };
}

function visibleRows(confirmed: IntroductionNotice[]) {
  const key = (ref: IntroductionNotice) => [ref.kind, ref.target_id, ref.version].join("/");
  const valid = new Set(confirmed.map(key));
  return (row: Notification) => {
    const target = noticeReference(row);
    return target !== undefined && valid.has(key(target));
  };
}

function groupItem(visible: Notification[]): NotificationItem | undefined {
  const last = visible.at(-1);
  if (!last) return;
  const item = describe(last, true);
  if (visible.length === 1) return item;
  item.title = "有 " + visible.length + " 人想认识你";
  item.read_at =
    visible
      .reduce<Date | null>((latest, row) => {
        if (!latest || !row.readAt) return null;
        return row.readAt > latest ? row.readAt : latest;
      }, last.readAt)
      ?.toISOString() ?? null;
  return item;
}

export function introductionPage(
  confirmed: IntroductionNotice[],
  rows: Notification[],
  duration: number,
  cursor?: string,
) {
  const visible = visibleRows(confirmed);
  const items: NotificationItem[] = [];
  let unread = 0;
  for (const group of groups(rows, duration)) {
    const item = groupItem(group.filter(visible));
    if (!item) continue;
    if (!item.read_at) unread++;
    // 上页的最后一条即使被撤回，余下的同组来信也不应在下一页重复出现。
    if (!group.some((row) => row.id === cursor)) items.push(item);
  }
  return { items, unread };
}

export async function openGroup(
  sources: NotifySources,
  group: Notification[],
  confirmed: IntroductionNotice[],
): Promise<NotificationOpen> {
  const selected = group.at(-1);
  if (!selected) return expired();
  const ref = noticeReference(selected);
  if (!ref) return resolveTarget(sources, selected);
  const rejection = await denied(sources, selected);
  if (rejection) return rejection;
  if (!group.some(visibleRows(confirmed))) return expired();
  const event_id = selected.eventId;
  if (group.length === 1) return { status: "available", target: { event_id, ...ref } };
  // 来信减少时也不把原链接改指另一位发起人。合并项不携带个人、原申请编号或时间。
  return {
    status: "available",
    target: { kind: "introduction", event_id, target_id: event_id, version: 1 },
  };
}
