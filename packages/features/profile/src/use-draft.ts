"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ProfileData } from "@jiaoji/schema";
import { api } from "@jiaoji/api-client";
import { useMatchConsent } from "./match-consent";

/** GET /me/profile/draft 的返回：草稿（本人视图）、阶段、清单、待确认 */
export type DraftView = {
  profile: ProfileData;
  draft_version: number;
  stage: string;
  stages: { id: string; label: string }[];
  checklist: {
    entries: {
      key: string;
      label: string;
      min: number;
      count: number;
      done: boolean;
      required: boolean;
    }[];
    done: number;
    total: number;
    pending: number;
  };
  pending: { id: string; block: string; text: string; quote?: string }[];
  /** 现在够不够发（只看已确认的内容）。thin 时发布前提醒，不拦 */
  readiness?: {
    level: "thin" | "fair" | "good";
    missing: string[];
    thin: string[];
    message: string;
  };
  lens: string;
  event: { id: string; title: string } | null;
  published_no: number | null;
};

export type PublishedDraft = DraftView & {
  public_page: boolean;
  public_profile: ProfileData | null;
};

export async function publishProfile(publicPage: boolean) {
  const next = await api<PublishedDraft>(
    "/me/profile/publish",
    "POST",
    { public_page: publicPage },
    AbortSignal.timeout(30000),
  );
  if (publicPage && next.public_page === true) return next;
  return { ...next, public_page: false, public_profile: null };
}

/** 对话和草稿侧栏发布的是同一版。公开授权只用于这一次提交。 */
export function useProfilePublisher(
  accountId: string | undefined,
  publishedNo: number | null | undefined,
) {
  const [publicPage, setPublicPage] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const sending = useRef(false);
  const consent = useMatchConsent(publishedNo === undefined ? undefined : accountId, !!publishedNo);
  const busy = publishing || !consent.ready || !!consent.saving || !!consent.saveError;

  async function publish() {
    if (sending.current) throw new Error("正在发布，请稍候");
    sending.current = true;
    setPublishing(true);
    try {
      await consent.beforePublish();
      const result = await publishProfile(publicPage);
      consent.reload();
      return result;
    } finally {
      setPublicPage(false);
      sending.current = false;
      setPublishing(false);
    }
  }
  return { publicPage, setPublicPage, busy, publish, consent };
}

/**
 * 读画像草稿。画像服务没开（接口 404）时返回 null，调用方退回旧的面板。
 * AI 每写一次、本人每点一下卡片都会 refresh；同一时间只留一次请求，后到的覆盖先到的。
 */
export function useProfileDraft(enabled: boolean) {
  const [view, setView] = useState<DraftView | null>(null);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const mine = ++seq.current;
    try {
      const next = await api<DraftView>("/me/profile/draft");
      if (mine === seq.current) {
        setView(next);
        setFailed(false);
      }
    } catch {
      if (mine === seq.current) setFailed(true);
    }
  }, [enabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const apply = useCallback((next: DraftView) => {
    seq.current += 1;
    setView(next);
    setFailed(false);
  }, []);

  return { view, failed, refresh, apply };
}
