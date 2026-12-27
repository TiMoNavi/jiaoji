import { ApiFailure } from "@jiaoji/api-client";
import { OwnedEvent } from "@jiaoji/schema";

/** 未完整收到活动就保留输入，避免误把丢失的响应当成空草稿或跳到另一场。 */
export function readOwnedEvent(response: unknown, id?: string) {
  const event = OwnedEvent.safeParse(response);
  if (!event.success || (id && event.data.id !== id)) {
    throw new ApiFailure("network", "未收到完整的活动信息，请重试。");
  }
  return event.data;
}
