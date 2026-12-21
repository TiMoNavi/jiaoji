"use client";

/** 个人主页用到的：账号信息、头像上传、联系方式的名称。接口见 apps/api/src/me。 */
import type { ContactAudience, ContactChannel, ContactInput, MyHome } from "@jiaoji/schema";
import { useCallback, useEffect, useState } from "react";
import { api, ApiFailure } from "@/src/modules/event/api";

export const CONTACT_KIND_NAME = { wechat_id: "微信号", phone: "手机号", email: "邮箱" } as const;
export const AUDIENCE_NAME: Record<ContactAudience, string> = {
  public: "所有人",
  event: "同一场活动的人",
  connected: "互相同意交换后",
  owner: "只有我",
};
/** 未成年人不能选“所有人” */
export const AUDIENCE_ORDER: ContactAudience[] = ["owner", "connected", "event", "public"];

export function useMyHome() {
  const [home, setHome] = useState<MyHome | null>(null);
  const [error, setError] = useState<ApiFailure | null>(null);
  const reload = useCallback(
    () =>
      api<MyHome>("/me").then(
        (value) => {
          setHome(value);
          setError(null);
          // 侧栏认头像版本号换缓存
          notifyAvatarChanged(value);
        },
        (failure) =>
          setError(failure instanceof ApiFailure ? failure : new ApiFailure("internal", "出错了")),
      ),
    [],
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  return { home, setHome, error, reload };
}

export function avatarUrl(handle: string | null, version: number | null) {
  return handle && version ? `/api/avatars/${encodeURIComponent(handle)}?v=${version}` : undefined;
}

export function notifyAvatarChanged(home: Pick<MyHome, "avatar_version">) {
  if (home.avatar_version) localStorage.setItem("jiaoji-avatar-v", String(home.avatar_version));
  else localStorage.removeItem("jiaoji-avatar-v");
  window.dispatchEvent(new Event("jiaoji-avatar"));
}

/** 把任意图片裁成正方形的 256px JPEG，几十 KB，不用传原图 */
export async function squareJpeg(file: File, size = 256): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("这个浏览器处理不了图片");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, size, size);
  context.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    size,
    size,
  );
  bitmap.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.88));
  if (!blob) throw new Error("处理图片失败");
  return blob;
}

export async function uploadAvatar(blob: Blob): Promise<MyHome> {
  const response = await fetch("/api/me/avatar", {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: blob,
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new ApiFailure(data?.error?.code ?? "internal", data?.error?.message ?? "上传失败");
  notifyAvatarChanged(data as MyHome);
  return data as MyHome;
}

export const contactsApi = {
  list: () => api<{ items: ContactChannel[] }>("/me/contacts").then((r) => r.items),
  add: (input: ContactInput) => api<ContactChannel>("/me/contacts", "POST", input),
  update: (id: string, input: ContactInput) =>
    api<ContactChannel>(`/me/contacts/${id}`, "PATCH", input),
  remove: (id: string) => api<void>(`/me/contacts/${id}`, "DELETE"),
};

/** 通知侧栏等地方重新读账号 */
export const accountChanged = () => window.dispatchEvent(new Event("jiaoji-account"));
