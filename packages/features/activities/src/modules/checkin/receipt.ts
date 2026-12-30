import type { ActivityView, CheckinSource } from "@jiaoji/schema";
import type { Checkin } from "../../activity-types";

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

export type Receipt =
  | { done: false; message: string; retry?: boolean }
  | { done: true; message: string; title: string; record: Attendance };

export interface Attendance {
  gate: string;
  session?: string;
  at: string;
  source?: CheckinSource | null;
  reference?: string;
}

// 只保留访问者自己的核对信息，工作人员的同一响应还可能带有完整到场名单。
export function attendance({ title, data }: Checkin): Attendance | undefined {
  const {
    checked_in_at: at,
    historical,
    session_label: session,
    source,
    checkin_ref: reference,
  } = data;
  if (!at || historical || !Number.isFinite(Date.parse(at))) return;
  return { gate: title, session, at, source, reference };
}

export function scanReceipt(view: ActivityView, activityId: string): Receipt {
  const record =
    view.kind === "checkin" && view.id?.toLowerCase() === activityId.toLowerCase()
      ? attendance(view)
      : undefined;
  if (!record) return { done: false, message: "没有查到本次记录，请重新扫描现场的签到码。" };
  return {
    done: true,
    record,
    title: [record.gate, record.session].filter(Boolean).join(" · "),
    message: receiptText(record.at, record.source),
  };
}
