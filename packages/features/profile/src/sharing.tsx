"use client";

import { useEffect, useRef, useState } from "react";
import { ProfilePaper } from "@jiaoji/web-kit/profile/profile-paper";
import { confirmPublication, type Publication, type ShareSource } from "./publication";
import { paperWidth } from "./export/paper";
import { saveCardImage } from "./save-card";
import type { ShareFeedback } from "./sharing-feedback";
import "./sharing.css";

type Action = "save" | "copy" | "share";
type Done = keyof typeof notices;
type Surface = { profile: Publication["profile"]; ready: (root: HTMLDivElement | null) => void };

async function shareLink(card: Publication, native: boolean): Promise<Done> {
  const url = window.location.origin + card.path;
  if (native && navigator.share) {
    try {
      await navigator.share({
        title: card.data.name + "的个人说明书",
        text: card.data.opening,
        url,
      });
      return "native";
    } catch (error) {
      if ((error as Error).name === "AbortError") return "";
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    return "unavailable";
  }
}

function mountPaper(show: (surface: Surface) => void) {
  return (profile: Surface["profile"]) =>
    new Promise<HTMLElement>((resolve) => {
      show({
        profile,
        ready: (node) => {
          if (node) resolve(node);
        },
      });
    });
}

function paperSurface(surface?: Surface) {
  if (!surface) return null;
  return (
    <div
      className="share-paper"
      ref={surface.ready}
      style={{ width: paperWidth }}
      aria-hidden
      inert
    >
      <ProfilePaper profile={surface.profile} />
    </div>
  );
}

async function perform(
  source: ShareSource,
  action: Action,
  show: (surface: Surface) => void,
  signal: AbortSignal,
): Promise<Done> {
  const current = await confirmPublication(source);
  if (!current || signal.aborted) return "expired";
  if (action !== "save") return shareLink(current, action === "share");
  return saveCardImage(current, mountPaper(show), signal);
}

const notices = {
  "": "",
  native: "已打开系统分享。是否真的发出，由你自己确认。",
  saved: "已开始下载。长图只含公开内容，不含联系方式。",
  copied: "链接已复制，访客只能看到公开内容。",
  expired: "公开内容已变化，请刷新页面，核对发布设置。",
  failed: "暂时无法分享，请检查网络后重试。",
  photo: "有照片未能读取，请检查网络后重新保存长图。",
  image: "长图未能完整生成，请用系统浏览器打开后重试。",
  timeout: "生成长图用时过长，请稍后重试。",
  unavailable: "浏览器不允许分享或复制，请用系统浏览器打开后重试。",
};

function withDeadline(task: Promise<Done>, controller: AbortController) {
  const deadline = window.setTimeout(() => controller.abort(), 45_000);
  const stopped = new Promise<Done>((resolve) => {
    controller.signal.addEventListener("abort", () => resolve("timeout"), { once: true });
  });
  return Promise.race([task, stopped]).finally(() => window.clearTimeout(deadline));
}

function useSharingState(source: ShareSource | null, eventId?: string) {
  const active = useRef<AbortController | null>(null);
  const [done, setDone] = useState<Done>("");
  const [busy, setBusy] = useState<Action | null>(null);
  const [surface, show] = useState<Surface>();
  const key = JSON.stringify([source, eventId]);
  useEffect(() => {
    setDone("");
    setBusy(null);
    show(undefined);
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [key]);
  return { active, done, setDone, busy, setBusy, surface, show };
}

export function useSharing(source: ShareSource | null, feedback?: ShareFeedback) {
  const { active, done, setDone, busy, setBusy, surface, show } = useSharingState(
    source,
    feedback?.scope.event?.id,
  );
  const send = async (action: Action) => {
    if (!source || active.current || done === "expired") return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(action);
    const { signal } = controller;
    try {
      const request = perform(source, action, show, signal);
      const result = await (action === "save" ? withDeadline(request, controller) : request);
      if (active.current !== controller) return;
      setDone(result);
      if (result === "copied" || result === "saved") feedback?.completed(result);
    } catch {
      if (!signal.aborted) setDone("failed");
    } finally {
      if (active.current === controller) {
        active.current = null;
        show(undefined);
        setBusy(null);
      }
    }
  };
  const notice = busy ? (busy === "save" ? "正在生成长图…" : "正在核对公开内容…") : notices[done];
  return { done, busy: !!busy, send, notice, paper: paperSurface(surface) };
}
