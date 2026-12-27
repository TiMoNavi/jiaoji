import type { Db } from "@jiaoji/db";
import type { NotificationItem, NotificationOpen } from "@jiaoji/schema";
import { and, asc, eq } from "drizzle-orm";
import {
  denied,
  describe,
  expired,
  resolveTarget,
  unavailable,
  type NotifySources,
} from "./access";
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

async function verify(sources: NotifySources, rows: Notification[]) {
  const targets = rows.map((row) => ({ target_id: row.targetId, version: row.version }));
  const { eventId: event_id, recipientId: user_id } = rows[0]!;
  if (sources.availableIntroductions) {
    const { available } = await sources.availableIntroductions({ event_id, user_id, targets });
    const confirmed = new Set(available.map((entry) => entry.target_id + "/" + entry.version));
    return rows.filter((row) => confirmed.has(row.targetId + "/" + row.version));
  }
  // 同进程的本机装配仍可逐条复核，且不把请求正文或联系渠道带进通知服务。
  const checks = await Promise.all(
    targets.map((target) =>
      sources.notificationTarget?.({
        ...target,
        event_id,
        user_id,
        kind: "introduction",
      }),
    ),
  );
  return rows.filter((_, index) => checks[index]?.available === true);
}

async function current(sources: NotifySources, rows: Notification[]) {
  const size = sources.availableIntroductions ? 500 : 8;
  const valid = new Set<string>();
  try {
    for (let offset = 0; offset < rows.length; offset += size) {
      const result = await verify(sources, rows.slice(offset, offset + size));
      for (const row of result) valid.add(row.id);
    }
  } catch {
    throw unavailable();
  }
  return valid;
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

export async function introductionPage(
  sources: NotifySources,
  rows: Notification[],
  duration: number,
  cursor?: string,
) {
  const valid = await current(sources, rows);
  const items: NotificationItem[] = [];
  let unread = 0;
  for (const group of groups(rows, duration)) {
    const item = groupItem(group.filter((row) => valid.has(row.id)));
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
): Promise<NotificationOpen> {
  const selected = group.at(-1);
  if (!selected) return expired();
  if (group.length === 1) return resolveTarget(sources, selected);
  const rejection = await denied(sources, selected);
  if (rejection) return rejection;
  const valid = await current(sources, group);
  if (!valid.size) return expired();
  const event_id = selected.eventId;
  // 来信减少时也不把原链接改指另一位发起人。合并项不携带个人、原申请编号或时间。
  return {
    status: "available",
    target: { kind: "introduction", event_id, target_id: event_id, version: 1 },
  };
}
