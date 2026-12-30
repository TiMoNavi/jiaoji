/** 广场用到的请求和图片处理。接口见 services/event/src/README.md 的“广场”一节。 */
import { api, ApiFailure } from "@jiaoji/api-client";
import type { EventPost } from "@jiaoji/schema";
export { uploadImage } from "@jiaoji/api-client";
export { POST_BODY_MAX, COMMENT_BODY_MAX, POST_IMAGES_MAX } from "@jiaoji/schema";

export type Filter = "all" | "announcement" | "mine";

export function instancePath(path: string, instanceId?: string, viaAlbum = false) {
  const scope = new URLSearchParams();
  if (instanceId !== undefined) scope.set("instance_id", instanceId);
  if (viaAlbum) scope.set("via_album", "1");
  return scope.size ? path + (path.includes("?") ? "&" : "?") + scope : path;
}

export function postAction(path: string, action: string) {
  const end = path.indexOf("?");
  return end === -1 ? path + "/" + action : path.slice(0, end) + "/" + action + path.slice(end);
}

export function postsPath(eventId: string, filter: Filter, cursor?: string) {
  const query = new URLSearchParams();
  if (filter === "mine") query.set("mine", "1");
  if (filter === "announcement") query.set("kind", "announcement");
  if (cursor) query.set("cursor", cursor);
  return "/events/" + eventId + "/posts" + (query.size ? "?" + query : "");
}

export function mergePosts(earlier: EventPost[], page: EventPost[]) {
  const unique = new Map([...earlier, ...page].map((post) => [post.id, post]));
  return [...unique.values()].sort((a, b) => Number(b.pinned) - Number(a.pinned));
}

export const removed = (error: unknown) =>
  error instanceof ApiFailure && ["unauthorized", "forbidden", "not_found"].includes(error.code);

export const uncertain = (error: unknown) =>
  error instanceof ApiFailure && ["network", "internal", "unavailable"].includes(error.code);

export async function plazaRequest<T>(
  path: string,
  method = "GET",
  body?: unknown,
  caller?: AbortSignal,
): Promise<T> {
  async function run() {
    const deadline = AbortSignal.timeout(15_000);
    const signal = caller ? AbortSignal.any([caller, deadline]) : deadline;
    const result = await api<T>(path, method, body, signal);
    if (result === null) throw new ApiFailure("internal", "没收到完整结果，请刷新确认。");
    return result;
  }
  try {
    return await run();
  } catch (failure) {
    if (method !== "GET" || caller?.aborted || !uncertain(failure)) throw failure;
    return run();
  }
}

export { prepareImage } from "@jiaoji/web-kit/poster/prepare-image";

export const imageUrl = (eventId: string, imageId: string, instanceId?: string, viaAlbum = false) =>
  instancePath(`/api/events/${eventId}/images/${imageId}`, instanceId, viaAlbum);

/** “刚刚 / 5 分钟前 / 3 小时前 / 2 天前 / 12月3日” */
export function timeAgo(iso: string, now = Date.now()) {
  const seconds = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (seconds < 60) return "刚刚";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时前`;
  if (seconds < 7 * 86400) return `${Math.floor(seconds / 86400)} 天前`;
  const date = new Date(iso);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}
