import type { MyHome, UploadedImage } from "@jiaoji/schema";
import { ApiFailure } from "./api";
import { request as send } from "./transport";

export async function uploadPhoto(blob: Blob): Promise<MyHome> {
  const response = await send("/api/me/avatar", {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: blob,
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new ApiFailure(data?.error?.code ?? "internal", data?.error?.message ?? "上传失败");

  return data as MyHome;
}

export async function uploadImage(
  eventId: string,
  image: { blob: Blob; width: number; height: number },
): Promise<UploadedImage> {
  let response: Response;
  try {
    response = await send(`/api/events/${eventId}/images?w=${image.width}&h=${image.height}`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: image.blob,
      cache: "no-store",
    });
  } catch {
    throw new ApiFailure("network", "网络连接失败，请稍后再试");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiFailure(data?.error?.code ?? "internal", data?.error?.message ?? "上传失败");
  }
  return data as UploadedImage;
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
    request.timeout = 120_000;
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

export async function postAttachment(ticket: Ticket, file: File) {
  const form = new FormData();
  for (const [key, value] of Object.entries(ticket.fields)) form.append(key, value);
  form.append("file", file);
  const sent = await send(ticket.url, { method: "POST", body: form });
  if (!sent.ok) throw new ApiFailure("internal", "上传没有成功，请再试一次");
}
