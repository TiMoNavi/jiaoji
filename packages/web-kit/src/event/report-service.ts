import { api, ApiFailure } from "@jiaoji/api-client";
import {
  ContentReport,
  originalWidgetId,
  ContentReportPage,
  type ContentReportQuery,
  type ContentReportReason,
  type ContentReportTargetKind,
  type CreateContentReport,
} from "@jiaoji/schema";

export type ReportTarget = { eventId: string; targetId: string } & (
  { kind: "post"; instanceId?: string } | { kind: "project" | "team"; activityId: string }
);

export const targetNames: Record<ContentReportTargetKind, string> = {
  post: "广场帖子",
  team: "队伍招募",
  project: "项目描述",
};
export const reasonNames: Record<ContentReportReason, string> = {
  advertising: "无关广告",
  harassment: "打扰他人",
  personal_data: "泄露个人资料",
};
export const statusNames = { pending: "待核查", hidden: "已撤下", kept: "已保留" };

// 局域网预览时浏览器可能没有 randomUUID。
export function reportRequestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

export function reportPath(eventId: string, kind: ContentReportTargetKind) {
  const board = kind === "post" ? "" : "/activities";
  return `/events/${encodeURIComponent(eventId)}${board}/content-reports`;
}

export function reportScopeMatches(row: ContentReport, instanceId?: string) {
  if (row.target_kind !== "post") return row.instance_id === undefined && instanceId === undefined;
  const base = originalWidgetId("plaza");
  return (row.instance_id ?? base).toLowerCase() === (instanceId ?? base).toLowerCase();
}

export async function listReports(
  eventId: string,
  kind: ContentReportTargetKind,
  scope: ContentReportQuery["scope"],
  cursor?: string,
  instanceId?: string,
) {
  const query = new URLSearchParams({ scope });
  if (instanceId !== undefined) query.set("instance_id", instanceId);
  if (cursor) query.set("cursor", cursor);
  const path = reportPath(eventId, kind) + "?" + query;
  const data = await api(path, "GET", undefined, AbortSignal.timeout(12_000));
  const page = ContentReportPage.safeParse(data);
  if (
    !page.success ||
    page.data.items.some(
      (item) =>
        !reportScopeMatches(item, instanceId) ||
        item.event_id !== eventId ||
        (item.target_kind === "post") !== (kind === "post"),
    )
  )
    throw new Error("无法核对本场举报记录，请刷新重试");
  return page.data;
}

function matches(row: ContentReport, target: ReportTarget, reason: ContentReportReason) {
  return (
    reportScopeMatches(row, target.kind === "post" ? target.instanceId : undefined) &&
    row.event_id === target.eventId &&
    row.target_id === target.targetId &&
    row.target_kind === target.kind &&
    row.reason === reason &&
    row.activity_id === (target.kind === "post" ? null : target.activityId)
  );
}

async function recover(target: ReportTarget, reason: ContentReportReason, error: unknown) {
  if (
    !(error instanceof ApiFailure) ||
    !["network", "unavailable", "internal", "conflict"].includes(error.code)
  )
    throw error;
  const page = await listReports(
    target.eventId,
    target.kind,
    "mine",
    undefined,
    target.kind === "post" ? target.instanceId : undefined,
  );
  const saved = page.items.find((row) => row.status === "pending" && matches(row, target, reason));
  if (!saved) throw error;
  return saved;
}

export async function sendReport(target: ReportTarget, reason: ContentReportReason, key: string) {
  const fields = { target_id: target.targetId, reason, request_id: key };
  const body: CreateContentReport =
    target.kind === "post"
      ? { ...fields, target_kind: "post" }
      : { ...fields, target_kind: target.kind, activity_id: target.activityId };
  const scope =
    target.kind === "post" && target.instanceId !== undefined
      ? "?instance_id=" + encodeURIComponent(target.instanceId)
      : "";
  const path = reportPath(target.eventId, target.kind) + scope;
  try {
    const result = await api(path, "POST", body, AbortSignal.timeout(12_000));
    const saved = ContentReport.safeParse(result);
    if (!saved.success || !matches(saved.data, target, reason))
      throw new Error("未能确认提交结果，请查看我的举报后重试");
    return saved.data;
  } catch (error) {
    return recover(target, reason, error);
  }
}
