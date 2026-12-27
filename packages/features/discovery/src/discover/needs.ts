import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { api, ApiFailure } from "@jiaoji/api-client";
import {
  ChangeEventNeed,
  CreateEventNeed,
  EventNeed,
  type NeedVisibility,
  type ResourceKind,
} from "@jiaoji/schema";

export const categories: Record<ResourceKind, string> = {
  skill: "技能",
  time: "时间",
  funding: "资金",
  network: "渠道人脉",
  equipment: "场地设备",
  data: "数据",
  job: "岗位",
  experience: "经验",
};
export type NeedDraft = ReturnType<typeof initialNeed>;
export function initialNeed(visibility: NeedVisibility, item?: EventNeed) {
  return {
    original: item,
    request_id: newRequestId(),
    text: item?.text ?? "",
    category: item?.category ?? null,
    visibility: item?.visibility ?? visibility,
    expires_at: item?.expires_at ?? null,
  };
}
export const activeNeeds = (items: EventNeed[]) => items.filter((row) => row.status === "active");
export const needsPath = (event: string) => "/match/events/" + event + "/needs";
export async function saveNeed(event: string, draft: NeedDraft) {
  const { original, request_id, text, visibility, category, expires_at } = draft;
  const fields = { text: text.trim(), visibility, category, expires_at };
  const input = original
    ? ChangeEventNeed.safeParse({ ...fields, version: original.version })
    : CreateEventNeed.safeParse({ ...fields, request_id });
  if (!input.success) throw new Error("请写下本场需要，最多 300 字，并检查停止时间。");
  const path = needsPath(event) + (original ? "/" + original.id : "");
  const response = await api<unknown>(
    path,
    original ? "PATCH" : "POST",
    input.data,
    AbortSignal.timeout(15_000),
  );
  const item = EventNeed.safeParse(response);
  if (!item.success || (original && item.data.id !== original.id))
    throw new Error("需要已变化，请刷新后确认。");
  if (
    item.data.text !== fields.text ||
    item.data.visibility !== fields.visibility ||
    item.data.category !== fields.category
  )
    throw new ApiFailure("conflict", "同一次提交已有不同内容，请刷新后核对保存的版本和可见范围。");
  return item.data;
}

export async function stopNeed(event: string, row: EventNeed) {
  const path = needsPath(event) + "/" + row.id + "/stop";
  const response = await api<unknown>(
    path,
    "POST",
    { version: row.version },
    AbortSignal.timeout(15_000),
  );
  const item = EventNeed.safeParse(response);
  if (!item.success || item.data.status !== "stopped" || item.data.id !== row.id)
    throw new Error("暂时无法确认是否已停止，请刷新后查看。");
  return item.data;
}
