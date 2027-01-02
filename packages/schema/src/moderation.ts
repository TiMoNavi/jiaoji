import { z } from "zod";
import { IsoDateTime, Uuid } from "./common";

export const ContentReportTargetKind = z.enum(["post", "team", "project"]);
export type ContentReportTargetKind = z.infer<typeof ContentReportTargetKind>;

// 对应线框的无关广告、打扰他人、泄露个人资料。不提交可能含个人资料的自由文本。
export const ContentReportReason = z.enum(["advertising", "harassment", "personal_data"]);
export type ContentReportReason = z.infer<typeof ContentReportReason>;

export const ContentReportStatus = z.enum(["pending", "hidden", "kept"]);
export type ContentReportStatus = z.infer<typeof ContentReportStatus>;

const submission = z.strictObject({
  request_id: Uuid,
  target_id: Uuid,
  reason: ContentReportReason,
});

export const CreateContentReport = z.discriminatedUnion("target_kind", [
  submission.extend({ target_kind: z.literal("post") }),
  submission.extend({ target_kind: z.enum(["team", "project"]), activity_id: Uuid }),
]);
export type CreateContentReport = z.infer<typeof CreateContentReport>;

export const ResolveContentReport = z.strictObject({
  request_id: Uuid,
  version: z.int().positive(),
  decision: z.enum(["hide", "keep"]),
});
export type ResolveContentReport = z.infer<typeof ResolveContentReport>;

export const ContentReportQuery = z.strictObject({
  scope: z.enum(["mine", "manage"]).default("mine"),
  cursor: Uuid.optional(),
});
export type ContentReportQuery = z.infer<typeof ContentReportQuery>;

/** 举报人查本人的记录，管理者看本场。不公开身份，也不复制被举报内容。 */
export const ContentReport = z
  .strictObject({
    id: Uuid,
    event_id: Uuid,
    instance_id: Uuid.optional(),
    target_kind: ContentReportTargetKind,
    target_id: Uuid,
    activity_id: Uuid.nullable(),
    reason: ContentReportReason,
    status: ContentReportStatus,
    version: z.int().positive(),
    created_at: IsoDateTime,
    resolved_at: IsoDateTime.nullable(),
  })
  .refine((item) => !item.instance_id || item.target_kind === "post")
  .refine((item) => (item.target_kind === "post") === (item.activity_id === null))
  .refine((item) => (item.status === "pending") === (item.resolved_at === null));
export type ContentReport = z.infer<typeof ContentReport>;

export const ContentReportPage = z.strictObject({
  items: z.array(ContentReport).max(50),
  next_cursor: Uuid.nullable(),
});
export type ContentReportPage = z.infer<typeof ContentReportPage>;
