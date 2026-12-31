import { useCallback } from "react";
import { ApiFailure } from "@jiaoji/api-client";
import { listReports } from "@jiaoji/web-kit/event/report-content";
import { useResource } from "./resources";

/** 管理队列按待核查优先分页。现场的队伍和作品共用一条队列，不需要逐个板块查询。 */
export async function pendingReport(
  eventId: string,
  instances: string[],
  includeActivities: boolean,
) {
  const requests = instances.map((id) => listReports(eventId, "post", "manage", undefined, id));
  if (includeActivities) requests.push(listReports(eventId, "team", "manage"));
  const pages = await Promise.allSettled(requests);
  for (const page of pages) {
    if (page.status !== "rejected") continue;
    const failure: unknown = page.reason;
    if (failure instanceof ApiFailure && ["unauthorized", "forbidden"].includes(failure.code))
      throw failure;
  }
  const found = pages.findIndex(
    (page) =>
      page.status === "fulfilled" && page.value.items.some((row) => row.status === "pending"),
  );
  if (found !== -1) return { instanceId: instances[found] };
  if (pages.some((page) => page.status === "rejected"))
    throw new Error("举报状态暂时无法核对，请重试");
  return null;
}

export function usePendingReport(eventId: string, instances: string[], includeActivities: boolean) {
  const sources = instances.join(",");
  const read = useCallback(async () => {
    const ids = sources.split(",").filter(Boolean);
    if (!includeActivities && ids.length < 2) return null;
    return pendingReport(eventId, ids, includeActivities);
  }, [eventId, sources, includeActivities]);
  return useResource(read);
}

export function selectedPlaza(ids: string[], original: string, choice?: string, pending?: string) {
  const selected = choice ?? pending ?? original;
  if (ids.includes(selected)) return selected;
  return ids.length === 1 ? ids[0] : undefined;
}
