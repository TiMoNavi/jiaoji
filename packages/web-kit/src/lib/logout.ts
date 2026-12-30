"use client";

import { useSyncExternalStore } from "react";
import { api, ApiFailure } from "@jiaoji/api-client";
import { clearOtherEventRosters } from "./event-draft-storage";

export const LOGOUT_SIGNAL = "jiaoji-account-logout";

function announceLogout() {
  // 当前标签不会收到自己写入产生的 storage 事件。
  clearOtherEventRosters();
  try {
    // 仅用变化值触发其他窗口的 storage 事件，不记录账号或会话内容。
    window.localStorage.setItem(LOGOUT_SIGNAL, String(Date.now()));
  } catch {
    // 禁用存储时仍应完成退出。收件箱重获焦点和整批返回时也会核对当前账号。
  }
}

type Destination = "/" | "/events";
type SignOut = { pending: boolean; error: string; destination: Destination; trigger?: HTMLElement };
const idle: SignOut = { pending: false, error: "", destination: "/" };
// 侧栏和账号页可同时显示。一个页面中所有入口共享同一个提交状态。
let state = idle;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function update(next: SignOut) {
  state = next;
  for (const notify of listeners) notify();
}

function problem(error: unknown, timedOut: boolean) {
  if (timedOut) return "退出请求超时，未能确认退出。请检查网络后重试。";
  if (error instanceof ApiFailure && error.code === "network")
    return "网络连接失败，未能确认退出。请恢复网络后重试。";
  return "未能确认退出登录。请稍后重试，在确认退出前请勿将设备交给他人。";
}

// 菜单项在点击后就会卸载。记住打开菜单的按钮，让键盘用户能从原处继续。
function currentTrigger() {
  if (typeof document === "undefined") return;
  const element = document.activeElement;
  if (!(element instanceof HTMLElement) || element === document.body) return;
  const id = element.closest('[role="menu"]')?.getAttribute("aria-labelledby");
  return id ? (document.getElementById(id) ?? undefined) : element;
}

export async function logout(destination: Destination = "/") {
  if (state.pending) return;
  const trigger = state.trigger ?? currentTrigger();
  update({ pending: true, error: "", destination, trigger });
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("退出请求超时"));
    }, 15_000);
  });
  try {
    const result = await Promise.race([
      api<unknown>("/auth/logout", "POST", undefined, controller.signal),
      deadline,
    ]);
    // 此接口只用 204 确认会话已撤销，不能把代理返回的登录页当作成功。
    if (result !== undefined) throw new Error("退出响应与约定不符");
    announceLogout();
    window.location.assign(destination);
    update(idle);
  } catch (error) {
    update({
      pending: false,
      error: problem(error, controller.signal.aborted),
      destination,
      trigger,
    });
  } finally {
    clearTimeout(timer);
  }
}

function dismiss() {
  if (state.pending) return;
  const { trigger } = state;
  update(idle);
  if (trigger?.isConnected)
    requestAnimationFrame(() => {
      if (state === idle && trigger.isConnected) trigger.focus({ preventScroll: true });
    });
}

function retry() {
  if (state.error) return logout(state.destination);
}

export function useLogout(destination: Destination = "/") {
  const { pending, error } = useSyncExternalStore(
    subscribe,
    () => state,
    () => idle,
  );
  return { pending, error, leave: () => logout(destination), retry, dismiss };
}
