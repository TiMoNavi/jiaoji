import { request } from "./transport";

/** 分享预览只读公开内容，只有访问页面时才传入当前请求的 Cookie。 */
export function fetchInvite(origin: string, code: string, cookie?: string) {
  return request(`${origin}/api/invites/${encodeURIComponent(code)}`, {
    ...(cookie === undefined ? {} : { headers: { cookie } }),
    cache: "no-store",
  }).catch(() => null);
}

export async function fetchLabState<T>(url: string): Promise<T> {
  const res = await request(url, { cache: "no-store", signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`实验台返回 ${res.status}`);
  return (await res.json()) as T;
}

export async function posterBackground(href: string) {
  const response = await request(href, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("无法读取背景图");
  return response.blob();
}

/** 流由后台持有。调用方用同一个信号处理取消和心跳超时。 */
export function openOrganizerUpdates(eventId: string, signal: AbortSignal): Promise<Response> {
  return request("/api/events/" + encodeURIComponent(eventId) + "/updates", {
    signal,
    cache: "no-store",
    redirect: "error",
    headers: { Accept: "text/event-stream" },
  });
}
