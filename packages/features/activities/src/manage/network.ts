import type { ActivityView, OnsitePeople } from "@jiaoji/schema";
import { api, ApiFailure } from "@jiaoji/api-client";
import { newId } from "../activity-api";

export async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    return await api<T>(path, method, body, controller.signal);
  } finally {
    clearTimeout(timeout);
  }
}

export function activityPath(eventId: string, activityId?: string) {
  const path = `/events/${eventId}/activities`;
  return activityId ? `${path}/${activityId}` : path;
}

export function onsitePeople(eventId: string, activityId: string) {
  return request<OnsitePeople>(activityPath(eventId, activityId) + "/people");
}

export function patchActivity(
  eventId: string,
  item: Pick<ActivityView, "id" | "version">,
  changes: Record<string, unknown>,
) {
  return request<ActivityView>(activityPath(eventId, item.id), "PATCH", {
    version: item.version,
    ...changes,
  });
}

/** 丢失写回执时，重试相同动作沿用请求号，避免补抽或补录两次。只在该页面内保存。 */
export function actionSender() {
  let previous: { key: string; id: string } | null = null;
  return async (eventId: string, activityId: string, action: string, input: unknown) => {
    const key = JSON.stringify([eventId, activityId, action, input]);
    const id = previous?.key === key ? previous.id : newId();
    previous = { key, id };
    try {
      const result = await request<ActivityView>(
        activityPath(eventId, activityId) + "/actions",
        "POST",
        {
          action,
          input,
          request_id: id,
        },
      );
      if (previous?.id === id) previous = null;
      return result;
    } catch (error) {
      if (error instanceof ApiFailure && error.code !== "network" && previous?.id === id)
        previous = null;
      throw error;
    }
  };
}
