import { z } from "zod";
import { IsoDateTime, Uuid } from "./common";

export const ExportReminderKind = z.enum(["export_ending", "export_week", "export_day"]);
export type ExportReminderKind = z.infer<typeof ExportReminderKind>;
export function isExportReminder(kind: NotificationKind): kind is ExportReminderKind {
  return ExportReminderKind.safeParse(kind).success;
}

export const DirectNotificationKind = z.enum([
  "approval",
  "event_change",
  "event_cancelled",
  "waitlist_promoted",
  "announcement",
  "schedule",
  "activity_update",
  "phase",
  "team_request",
  "team_result",
  "introduction",
  "introduction_result",
  "report_result",
]);
export type DirectNotificationKind = z.infer<typeof DirectNotificationKind>;

export const NotificationKind = z.enum([
  ...DirectNotificationKind.options,
  ...ExportReminderKind.options,
]);
export type NotificationKind = z.infer<typeof NotificationKind>;

export const NotificationTarget = z.strictObject({
  event_id: Uuid,
  kind: NotificationKind,
  target_id: Uuid,
  version: z.int().positive(),
});
const OpenedTarget = NotificationTarget.extend({ instance_id: Uuid.optional() });
export type NotificationTarget = z.infer<typeof OpenedTarget>;

/** 不接受正文或跳转地址。导出提醒只能由通知服务按当前管理权限选人。 */
const direct = NotificationTarget.extend({
  kind: DirectNotificationKind,
  recipient_ids: z.array(Uuid).max(5000),
  occurred_at: IsoDateTime,
});
export const NotificationRequest = z.union([
  direct,
  direct.extend({ kind: ExportReminderKind, recipient_ids: z.literal("managers") }),
  direct.extend({
    kind: z.enum(["announcement", "schedule", "phase"]),
    recipient_ids: z.literal("active"),
  }),
]);
export type NotificationRequest = z.infer<typeof NotificationRequest>;

/** 打开时再按当前权限查目标。失去场内资格后列表只显示通用提示。 */
export const NotificationItem = z.strictObject({
  id: Uuid,
  kind: NotificationKind.nullable(),
  title: z.string(),
  occurred_at: IsoDateTime,
  read_at: IsoDateTime.nullable(),
});
export type NotificationItem = z.infer<typeof NotificationItem>;

export const NotificationSummary = z.strictObject({
  unread_count: z.int().nonnegative(),
  items: z.array(NotificationItem).max(2),
});
export type NotificationSummary = z.infer<typeof NotificationSummary>;

export const NotificationPage = NotificationSummary.extend({
  items: z.array(NotificationItem).max(50),
  next_cursor: Uuid.nullable(),
});
export type NotificationPage = z.infer<typeof NotificationPage>;

export const NotificationOpen = z.union([
  z.strictObject({ status: z.literal("available"), target: OpenedTarget }),
  z.strictObject({ status: z.enum(["expired", "forbidden"]), message: z.string() }),
]);
export type NotificationOpen = z.infer<typeof NotificationOpen>;
