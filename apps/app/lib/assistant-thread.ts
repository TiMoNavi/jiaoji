"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MemberHome } from "@jiaoji/schema";
import { api, ApiFailure } from "@jiaoji/api-client";
import { conversationDetail } from "./conversation-detail";
import { assistantPurpose } from "@/app/(product)/find/direction";
import { eventPhase } from "@jiaoji/web-kit/lib/session";
import {
  ask,
  inspectAssistant,
  remember,
  restore,
  verifyAccess,
  type AssistantScope,
  type EntryCheck,
  type Transcript,
} from "./assistant-session";

type RosterFailure = { scope: AssistantScope; reason: string };
type Ready = Extract<EntryCheck, { state: "ready" }> & {
  thread: Transcript;
  question?: string;
  rosterError?: string;
};
type Page =
  | Ready
  | Exclude<EntryCheck, { state: "ready" }>
  | { state: "checking" | "anonymous" }
  | { state: "unavailable"; scope?: AssistantScope };

const timed = (controller: AbortController) =>
  AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);

function watch(load: () => void, hide: () => void) {
  const refresh = () => (document.hidden ? hide() : load());
  const back = (event: PageTransitionEvent) => {
    if (event.persisted) refresh();
  };
  const storage = (event: StorageEvent) => {
    if (!event.key || /^jiaoji-(account|assistant:|profile-done)/.test(event.key)) refresh();
  };
  window.addEventListener("jiaoji-account", refresh);
  window.addEventListener("storage", storage);
  window.addEventListener("focus", refresh);
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", back);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    window.removeEventListener("jiaoji-account", refresh);
    window.removeEventListener("storage", storage);
    window.removeEventListener("focus", refresh);
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("pageshow", back);
    document.removeEventListener("visibilitychange", refresh);
  };
}

async function explicitHome(scope: AssistantScope, controller: AbortController) {
  const home = await api<
    MemberHome & { assistants?: { people: boolean; activity: boolean } | null }
  >(`/events/${scope.eventId}/home`, "GET", undefined, timed(controller));
  if (home?.event_id !== scope.eventId)
    throw new ApiFailure("forbidden", "这个入口在本场暂时不可用，请查看活动主页");
  return home;
}

export async function openAssistant(
  controller: AbortController,
  expected?: string,
  fallback?: RosterFailure,
): Promise<Page> {
  const check = await inspectAssistant(
    "activity",
    timed(controller),
    expected ?? fallback?.scope.eventId,
  );
  if (check.state !== "ready") return check;
  let scope = check.scope;
  if (
    fallback &&
    (scope.eventId !== fallback.scope.eventId || scope.userId !== fallback.scope.userId)
  )
    return { state: "unavailable" };
  try {
    const home = await explicitHome(scope, controller);
    // 星球暂时不可用时，只恢复同人同场的活动问答。原找人会话和人物指令都不带入。
    const preferred = assistantPurpose(home, eventPhase(check.event) === "ended");
    const purpose = fallback ? "activity" : preferred;
    scope = { ...scope, purpose };
    if (!home.ended && !home.assistants?.[purpose]) return { state: "unavailable", scope };
    const thread = await restore(scope, timed(controller));
    const notice = fallback && preferred === "people" ? { rosterError: fallback.reason } : {};
    return { ...check, scope, thread, home, ...notice };
  } catch {
    return { state: "unavailable", scope };
  }
}

function useWorkspace(expected?: string) {
  const [page, setPage] = useState<Page>({ state: "checking" });
  const active = useRef<AbortController | null>(null);
  const hide = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setPage({ state: "checking" });
  }, []);
  const load = useCallback(
    async (fallback?: RosterFailure) => {
      hide();
      if (document.hidden) return;
      const controller = new AbortController();
      active.current = controller;
      try {
        const result = await openAssistant(controller, expected, fallback);
        if (!controller.signal.aborted) setPage(result);
      } catch (error) {
        if (controller.signal.aborted) return;
        setPage({
          state:
            error instanceof ApiFailure && error.code === "unauthorized"
              ? "anonymous"
              : "unavailable",
        });
      }
    },
    [hide, expected],
  );
  useEffect(() => {
    void load();
    const stop = watch(load, hide);
    return () => {
      active.current?.abort();
      stop();
    };
  }, [hide, load]);
  return { page, setPage, active, load };
}

type Workspace = ReturnType<typeof useWorkspace>;
function useReview({ page, active, load }: Workspace) {
  useEffect(() => {
    const controller = active.current;
    if (!controller || page.state !== "ready") return;
    const { scope, thread, event } = page;
    const wasEnded = eventPhase(event) === "ended";
    const review = async () => {
      const signal = timed(controller);
      try {
        if (thread.entries.length) await verifyAccess(scope, thread.conversationId, signal);
        else {
          const check = await inspectAssistant(scope.purpose, signal, scope.eventId);
          if (
            check.state !== "ready" ||
            check.scope.eventId !== scope.eventId ||
            check.scope.userId !== scope.userId
          )
            throw new Error();
        }
        const home = await explicitHome(scope, controller);
        const ended = eventPhase(event) === "ended";
        if (
          wasEnded !== ended ||
          assistantPurpose(home, ended) !== (page.rosterError ? "people" : scope.purpose) ||
          (!home.ended && !home.assistants?.[scope.purpose])
        )
          void load();
      } catch {
        if (!controller.signal.aborted) void load();
      }
    };
    const timer = window.setInterval(review, 30_000);
    return () => window.clearInterval(timer);
  }, [active, load, page]);
}

function usePersonDetail({ page, active, setPage }: Workspace) {
  return useCallback(
    async (id: string, recommendationId?: string, dialog?: AbortSignal) => {
      const controller = active.current;
      if (!controller || page.state !== "ready" || page.scope.purpose !== "people")
        throw new ApiFailure("forbidden", "请从当前活动重新打开");
      const { scope, thread } = page;
      const signal = dialog ? AbortSignal.any([timed(controller), dialog]) : timed(controller);
      try {
        signal.throwIfAborted();
        await verifyAccess(scope, thread.conversationId, signal);
        const detail = await conversationDetail(
          id,
          scope.eventId,
          thread.conversationId,
          recommendationId,
          signal,
        );
        await verifyAccess(scope, thread.conversationId, signal);
        return detail;
      } catch (error) {
        if (dialog?.aborted) throw error;
        if (!controller.signal.aborted) {
          controller.abort();
          setPage({ state: "unavailable", scope });
        }
        throw new ApiFailure("forbidden", "这位成员暂时不可见，请重新核对");
      }
    },
    [page, active, setPage],
  );
}

export function useAssistant(expected?: string) {
  const workspace = useWorkspace(expected);
  const { page, setPage, active, load } = workspace;
  useReview(workspace);
  const loadPerson = usePersonDetail(workspace);
  const sending = useRef<AbortController | null>(null);
  const reset = () => {
    if ("scope" in page && page.scope) remember(page.scope, null);
    void load();
  };
  const send = async (value: string) => {
    const controller = active.current;
    const text = value.trim();
    if (
      !text ||
      !controller ||
      sending.current === controller ||
      page.state !== "ready" ||
      page.question
    )
      return;
    if (eventPhase(page.event) === "ended") return;
    sending.current = controller;
    setPage({ ...page, question: text });
    try {
      const thread = await ask(page.scope, page.thread, text, controller.signal);
      if (!controller.signal.aborted) setPage({ ...page, thread });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiFailure && error.code === "unauthorized")
        setPage({ state: "anonymous" });
      else setPage({ state: "unavailable", scope: page.scope });
    } finally {
      if (sending.current === controller) sending.current = null;
    }
  };
  return { page, load, reset, send, loadPerson };
}
