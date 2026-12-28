"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProfileData } from "@jiaoji/schema";
import { api } from "@jiaoji/api-client";
import { publishProfile, validVersion } from "./publish-request";
import { useMatchConsent } from "./match-consent";
import { useSummaries } from "./use-summaries";
import { checkOwner, WrongOwner } from "./preview-account";
import { usePreviewOwner } from "./preview-owner";
export { PreviewOwner } from "./preview-owner";
import { draftPath } from "./draft-path";
export { draftPath };

/** GET /me/profile/draft 的返回：草稿（本人视图）、阶段、清单、待确认 */
export type DraftView = {
  profile: ProfileData;
  owner_id?: string;
  registration?: Record<string, "role" | "skills">;
  draft_version: number;
  stage: string;
  stages: { id: string; label: string }[];
  profile_progress?: { done: number; total: number };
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

export { publishProfile };

type DraftTarget = {
  accountId: string | undefined;
  draftVersion: number | undefined;
  eventId?: string;
};

function usePublicationAttempt(target: DraftTarget) {
  const [permission, setPermission] = useState<DraftTarget | null>(null);
  const [active, setActive] = useState<DraftTarget | null>(null);
  const sending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      sending.current?.abort();
      sending.current = null;
    },
    [target],
  );
  const setPublicPage = (value: boolean) => setPermission(value ? target : null);
  function begin() {
    if (sending.current) throw new Error("正在发布，请稍候");
    const controller = new AbortController();
    sending.current = controller;
    setActive(target);
    return {
      signal: controller.signal,
      finish() {
        if (sending.current !== controller) return;
        sending.current = null;
        setPermission(null);
        setActive(null);
      },
    };
  }
  return { publicPage: permission === target, setPublicPage, publishing: active === target, begin };
}

/** 兼容旧版没有发布检查的返回，最终始终由服务端校验本人草稿。 */
export function needsIntroduction(draft: DraftView | null) {
  return (
    !!draft?.readiness &&
    !draft.profile.facts.some(
      (fact) =>
        fact.status === "confirmed" && (fact.block === "cover" || fact.block === "interests"),
    )
  );
}

/** 对话和草稿侧栏发布的是同一版。公开授权只用于这一次提交。 */
export function useProfilePublisher(
  accountId: string | undefined,
  draft: DraftView | null,
  eventId?: string,
) {
  const owner = usePreviewOwner();
  const draftVersion = draft?.draft_version;
  const target = useMemo(
    () => ({ accountId, draftVersion, eventId }),
    [accountId, draftVersion, eventId],
  );
  const ready =
    !!accountId &&
    owner?.id === accountId &&
    draft?.owner_id === accountId &&
    validVersion(draftVersion);
  const { publicPage, setPublicPage, publishing, begin } = usePublicationAttempt(target);
  const consent = useMatchConsent(ready ? owner : undefined, !!draft?.published_no);
  const busy = !ready || publishing || !consent.ready || !!consent.saving || !!consent.saveError;
  const missingIntro = needsIntroduction(draft);
  const summaries = useSummaries(draft, target);

  async function publish() {
    if (!ready) throw new Error("请等本人草稿加载完成后再发布");
    if (missingIntro) throw new Error("请先确认一句话介绍或一项兴趣，再发布画像。");
    const attempt = begin();
    try {
      if (summaries.current?.loading) summaries.reset();
      await consent.beforePublish();
      const input = { ...target, publicPage, confirmedSummaries: summaries.confirmed };
      const result = await owner.write(attempt.signal, (signal) => publishProfile(input, signal));
      summaries.reset();
      consent.reload();
      return result;
    } finally {
      attempt.finish();
    }
  }
  return { publicPage, setPublicPage, busy, publish, consent, missingIntro, summaries };
}

type DraftOwner = { id: string | undefined; eventId?: string };
type LoadedDraft = { owner: DraftOwner; view: DraftView | null; failed: boolean };
type PendingDraft = { owner: DraftOwner; request?: AbortController };

export function checkedDraft(id: string, view: DraftView) {
  checkOwner(id, view?.owner_id);
  return view;
}

function useDraftApply(owner: DraftOwner, account: ReturnType<typeof usePreviewOwner>) {
  const pending = useRef<PendingDraft | null>(null);
  const [loaded, setLoaded] = useState<LoadedDraft>();
  const apply = useCallback(
    (view: DraftView | null) => {
      if (!owner.id || pending.current?.owner !== owner || account?.signal.aborted) return;
      pending.current.request?.abort();
      try {
        if (view) checkedDraft(owner.id, view);
        setLoaded({ owner, view, failed: !view });
      } catch (error) {
        if (error instanceof WrongOwner) account?.discard("changed");
        setLoaded({ owner, view: null, failed: true });
      }
    },
    [owner, account],
  );
  return { pending, apply, loaded };
}

/** 按账号隔离草稿。只接收本次登录最后一次请求，切换账号时立即隐藏上一份。 */
export function useProfileDraft(accountId: string | undefined, eventId?: string) {
  const owner = useMemo(() => ({ id: accountId, eventId }), [accountId, eventId]);
  const account = usePreviewOwner();
  const { pending, apply, loaded } = useDraftApply(owner, account);
  const refresh = useCallback(async () => {
    if (!owner.id || pending.current?.owner !== owner || account?.signal.aborted) return;
    pending.current.request?.abort();
    const request = (pending.current.request = new AbortController());
    const signals = [request.signal, AbortSignal.timeout(15_000)];
    if (account) signals.push(account.signal);
    const active = AbortSignal.any(signals);
    try {
      const view = await api<DraftView>(
        draftPath("draft", owner.eventId),
        "GET",
        undefined,
        active,
      );
      active.throwIfAborted();
      apply(view);
    } catch {
      if (!request.signal.aborted) apply(null);
    }
  }, [owner, account, apply, pending]);
  useEffect(() => {
    pending.current = { owner };
    void refresh();
    return () => {
      pending.current?.request?.abort();
      pending.current = null;
    };
  }, [owner, pending, refresh]);
  const current = loaded?.owner === owner ? loaded : undefined;
  return { view: current?.view ?? null, failed: current?.failed ?? false, refresh, apply };
}
