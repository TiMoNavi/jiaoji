"use client";

import { useEffect, useRef, useState } from "react";
import { confirmPublication, type Publication, type ShareSource } from "./publication";
import { ShareProofDialog } from "./export/proof";
import { defaultShareChoices, type ShareChoices } from "./export/options";
import type { ShareFeedback } from "./sharing-feedback";
import "./sharing.css";

type Action = "save" | "copy" | "share";
type Done = keyof typeof notices;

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

const notices = {
  "": "",
  native: "已打开系统分享。是否真的发出，由你自己确认。",
  saved: "已开始下载你核对过的长图，请查看浏览器下载记录。",
  copied: "链接已复制，访客只能看到公开内容。",
  expired: "公开内容已变化，或联系方式已更新。请刷新页面，重新核对后再分享。",
  failed: "暂时无法分享，请检查网络后重试。",
  unavailable: "浏览器不允许分享或复制，请用系统浏览器打开后重试。",
};

function useSharingState(key: string) {
  const active = useRef<AbortController | null>(null);
  const [done, setDone] = useState<Done>("");
  const [pending, busy] = useState(false);
  const [proof, show] = useState("");

  useEffect(() => {
    setDone("");
    busy(false);
    show("");
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [key]);
  return { active, done, setDone, pending, busy, proof, show };
}

async function shareConfirmed(
  source: ShareSource,
  native: boolean,
  signal: AbortSignal,
): Promise<Done> {
  const current = await confirmPublication(source);
  if (signal.aborted) return "";
  return current ? shareLink(current, native) : "expired";
}

export function useSharing(
  source: ShareSource | null,
  feedback?: ShareFeedback,
  initial: ShareChoices = defaultShareChoices,
) {
  const key = JSON.stringify([source, feedback?.scope.event?.id]);
  const { active, done, setDone, pending, busy, proof, show } = useSharingState(key);
  const complete = (result: Done) => {
    show("");
    setDone(result);
    if (result === "copied" || result === "saved") feedback?.completed(result);
  };
  const send = async (action: Action) => {
    if (!source || active.current || done === "expired" || proof) return;
    if (action === "save") return show(key);
    const request = new AbortController();
    active.current = request;
    busy(true);
    try {
      const result = await shareConfirmed(source, action === "share", request.signal);
      if (!request.signal.aborted) complete(result);
    } catch {
      if (!request.signal.aborted) setDone("failed");
    } finally {
      if (active.current === request) {
        active.current = null;
        busy(false);
      }
    }
  };
  const notice = pending ? "正在核对公开内容…" : notices[done];
  const paper =
    proof === key && source ? (
      <ShareProofDialog {...{ source, initial, complete }} close={() => show("")} />
    ) : null;
  return { done, busy: pending || !!paper, send, notice, paper };
}
