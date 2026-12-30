import type { MyHome, UploadedImage } from "@jiaoji/schema";
import { ApiFailure } from "./api";
import { request as send } from "./transport";

const MAX_UPLOAD_MS = 120_000;

async function transfer<T>(
  caller: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<T>,
) {
  const deadline = AbortSignal.timeout(MAX_UPLOAD_MS);
  const signal = caller ? AbortSignal.any([caller, deadline]) : deadline;
  try {
    signal.throwIfAborted();
    const data = await run(signal);
    signal.throwIfAborted();
    return data;
  } catch (error) {
    if (signal.aborted) {
      const timedOut = deadline.aborted || signal.reason?.name === "TimeoutError";
      throw new ApiFailure(
        "network",
        timedOut ? "上传超时，请重新上传" : "已取消上传，可重新选择文件",
      );
    }
    if (error instanceof ApiFailure) throw error;
    throw new ApiFailure("network", "网络连接失败，请稍后再试");
  }
}

function sendJpeg<T>(url: string, method: "PUT" | "POST", blob: Blob, caller?: AbortSignal) {
  return transfer(caller, async (signal) => {
    const response = await send(url, {
      method,
      headers: { "Content-Type": "image/jpeg" },
      body: blob,
      cache: "no-store",
      signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new ApiFailure(data?.error?.code ?? "internal", data?.error?.message ?? "上传失败");
    }
    if (!data || typeof data !== "object")
      throw new ApiFailure("internal", "未收到上传结果，请重试");
    return data as T;
  });
}

export function uploadPhoto(blob: Blob, signal?: AbortSignal): Promise<MyHome> {
  return sendJpeg<MyHome>("/api/me/avatar", "PUT", blob, signal);
}

export function uploadImage(
  eventId: string,
  image: { blob: Blob; width: number; height: number },
  signal?: AbortSignal,
  instanceId?: string,
): Promise<UploadedImage> {
  const url = `/api/events/${encodeURIComponent(eventId)}/images?w=${image.width}&h=${image.height}`;
  const scope = instanceId === undefined ? "" : "&instance_id=" + encodeURIComponent(instanceId);
  return sendJpeg<UploadedImage>(url + scope, "POST", image.blob, signal);
}

type Ticket = { url: string; fields: Record<string, string> };

export function postMaterial(
  upload: Ticket,
  file: File,
  mime: string,
  onProgress: (done: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(upload.fields)) form.set(key, value);
    form.set("file", new Blob([file], { type: mime }), file.name);
    const request = new XMLHttpRequest();
    request.open("POST", upload.url);
    request.timeout = MAX_UPLOAD_MS;
    request.ontimeout = () => reject(new Error("上传超时，请重新上传"));
    request.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    request.onload = () =>
      request.status >= 200 && request.status < 300
        ? resolve()
        : reject(new Error(`上传没成功（${request.status}）`));
    request.onerror = () => reject(new Error("上传没成功：连不上存储服务"));
    request.send(form);
  });
}

export async function postAttachment(ticket: Ticket, file: File, signal?: AbortSignal) {
  const form = new FormData();
  for (const [key, value] of Object.entries(ticket.fields)) form.append(key, value);
  form.append("file", file);
  return transfer(signal, async (stop) => {
    const sent = await send(ticket.url, { method: "POST", body: form, signal: stop });
    if (!sent.ok) throw new ApiFailure("internal", "上传没有成功，请再试一次");
  });
}
