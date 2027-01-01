"use client";

/** 个人主页用到的：账号信息、头像上传、联系方式的名称。接口见 apps/api/src/me。 */
import type { ContactAudience, ContactChannel, ContactInput, MyHome } from "@jiaoji/schema";
import { CONTACT_TEXT_KINDS, type ContactKind } from "@jiaoji/schema";
import { expectedContactOwner } from "../profile/contact-access";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiFailure, uploadPhoto } from "@jiaoji/api-client";

export const CONTACT_KIND_NAME = Object.fromEntries(
  CONTACT_TEXT_KINDS.map(({ kind, name }) => [kind, name]),
) as Record<ContactKind, string>;
export const AUDIENCE_NAME: Record<ContactAudience, string> = {
  public: "所有登录用户",
  event: "同一场活动的人",
  connected: "好友",
  owner: "只有我",
};
export const AUDIENCE_ORDER: ContactAudience[] = ["owner", "connected", "event", "public"];
export const CONTACT_AUDIENCE_OPTIONS = AUDIENCE_ORDER.map((value) => ({
  value,
  label: `${AUDIENCE_NAME[value]}可见`,
}));

function usePageRestore(
  reload: () => Promise<void>,
  setHome: (home: MyHome | null) => void,
  active: React.RefObject<AbortController | null>,
) {
  useEffect(() => {
    void reload();
    const hide = (event: PageTransitionEvent) => {
      if (event.persisted) setHome(null);
    };
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) void reload();
    };
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", resume);
    return () => {
      active.current?.abort();
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", resume);
    };
  }, [reload, setHome, active]);
}
export function useMyHome() {
  const [home, update] = useState<MyHome | null>(null);
  const [error, setError] = useState<ApiFailure | null>(null);
  const active = useRef<AbortController | null>(null);
  const setHome = useCallback((value: MyHome | null) => {
    active.current?.abort();
    update(value);
    setError(null);
  }, []);
  const reload = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    try {
      const value = await api<MyHome>("/me", "GET", undefined, signal);
      if (controller.signal.aborted) return;
      setHome(value);
      notifyAvatarChanged(value);
    } catch (failure) {
      if (controller.signal.aborted) return;
      update(null);
      setError(
        failure instanceof ApiFailure ? failure : new ApiFailure("internal", "主页加载失败"),
      );
    }
  }, [setHome]);
  usePageRestore(reload, setHome, active);
  return { home, setHome, error, reload };
}

export const SMALL_DEFAULT_AVATAR = "/_next/image?url=%2Favatars%2Fdefault-circle.png&w=128&q=75";

export function avatarUrl(handle: string | null, version: number | null) {
  return handle && version ? `/api/avatars/${encodeURIComponent(handle)}?v=${version}` : undefined;
}

export function notifyAvatarChanged(home: Pick<MyHome, "avatar_version">) {
  try {
    if (home.avatar_version) localStorage.setItem("jiaoji-avatar-v", String(home.avatar_version));
    else localStorage.removeItem("jiaoji-avatar-v");
  } catch {
    // 无痕浏览可能禁用本地存储，仍以服务返回的最新主页为准。
  }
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
  const data = await uploadPhoto(blob);
  notifyAvatarChanged(data);
  return data;
}

export const contactsApi = {
  list: (signal?: AbortSignal) =>
    api<{ items: ContactChannel[] }>(
      "/me/contacts",
      "GET",
      undefined,
      contactDeadline(signal),
    ).then((r) => r.items),
  add: (input: ContactInput, viewer: string, signal?: AbortSignal) =>
    api<ContactChannel>(
      "/me/contacts",
      "POST",
      { ...input, expected_user_id: expectedContactOwner(viewer) },
      contactDeadline(signal),
    ),
  update: (id: string, input: ContactInput, signal?: AbortSignal) =>
    api<ContactChannel>(`/me/contacts/${id}`, "PATCH", input, contactDeadline(signal)),
  remove: (id: string, signal?: AbortSignal) =>
    api<void>(`/me/contacts/${id}`, "DELETE", undefined, contactDeadline(signal)),
};

function contactDeadline(signal?: AbortSignal) {
  const deadline = AbortSignal.timeout(15_000);
  return signal ? AbortSignal.any([signal, deadline]) : deadline;
}

/** 通知侧栏等地方重新读账号 */
export const accountChanged = () => window.dispatchEvent(new Event("jiaoji-account"));
