import type { ActivityView, CheckinSource } from "@jiaoji/schema";

export function checkinSource(source?: CheckinSource | null, by?: "organizer" | "scan") {
  const labels: Record<CheckinSource, string> = {
    owner: "创建者补签",
    admin: "管理员补签",
    staff: "工作人员补签",
    manual: "人工补签",
    scan: "扫码签到",
  };
  return labels[source ?? (by === "scan" ? "scan" : "manual")];
}

export function receiptText(at: string, source?: CheckinSource | null) {
  const local = new Date(at).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return [`签到成功（${local}）`, source && source !== "scan" ? checkinSource(source) : ""]
    .filter(Boolean)
    .join(" · ");
}

export type Receipt = { done: boolean; message: string; retry?: boolean; title?: string };

export function scanReceipt(view: ActivityView, activityId: string): Receipt {
  if (
    view.kind !== "checkin" ||
    view.id?.toLowerCase() !== activityId.toLowerCase() ||
    !view.data.checked_in_at ||
    view.data.historical
  ) {
    return { done: false, message: "没有查到本次记录，请重新扫描现场的签到码。" };
  }
  return {
    done: true,
    title: [view.title, view.data.session_label].filter(Boolean).join(" · "),
    message: receiptText(view.data.checked_in_at, view.data.source),
  };
}
