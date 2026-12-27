import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAgentThread } from "@/lib/agent";
import { finishHandoff, rememberProfileReturn } from "@/lib/assistant-return";
import { opening } from "@/lib/interview-first";
import type { EventSummary, ProfileData } from "@jiaoji/schema";
import { goLogin, markProfileDone, type Account } from "@jiaoji/web-kit/lib/session";
import { interviewStepKey } from "@jiaoji/web-kit/lib/threads";
import { errorText } from "@jiaoji/api-client";
import { agentItems } from "./agent-view";
import { useInterviewStep } from "./interview-step";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";
import {
  useProfileDraft,
  useProfilePublisher,
  type PublishedDraft,
} from "@jiaoji/feature-profile/use-draft";

export type InterviewContext = { account: Account; event: EventSummary | null };

export function useInterviewReturn(userId: string, eventId: string | undefined) {
  const entry = useSearchParams().toString();
  useEffect(() => {
    // 无效或不再参加的场次也要清空上一跳，不能恢复到同账号的另一场。
    rememberProfileReturn(userId, eventId ?? "");
  }, [userId, eventId, entry]);
}

function useDraftThread({ account, event }: InterviewContext) {
  const router = useRouter();
  const eventId = event?.id;
  const draft = useProfileDraft(account.id, eventId);
  const publisher = useProfilePublisher(account.id, draft.view, eventId);
  const thread = useAgentThread("profile", account.id, {
    eventId,
    onUnauthorized: () => goLogin(),
    onToolFinished: (tool) => {
      if (tool.startsWith("profile.") || tool.startsWith("ui.")) void draft.refresh();
    },
  });
  useInterviewReturn(account.id, event?.id);
  const scope = interviewStepKey(account.id, eventId);
  const step = useInterviewStep(scope, draft, thread.entries.length > 0, eventId);
  useEffect(() => {
    window.addEventListener("jiaoji-avatar", draft.refresh);
    return () => window.removeEventListener("jiaoji-avatar", draft.refresh);
  }, [draft.refresh]);
  return { router, account, event, eventId, draft, publisher, thread, step };
}

function useInterviewState(context: InterviewContext) {
  const base = useDraftThread(context);
  const [share, setShare] = useState<PublishedDraft | null>(null);
  const [viewing, setViewing] = useState(false);
  const [progress, setProgress] = useState("");
  const hasPublished = !!base.draft.view?.published_no;
  const busy = base.thread.busy || !!progress || base.step.saving;
  return {
    ...base,
    share,
    setShare,
    viewing,
    setViewing,
    hasPublished,
    progress,
    setProgress,
    busy,
  };
}

type InterviewState = ReturnType<typeof useInterviewState>;

function useOpening({ thread, step, event, busy, draft }: InterviewState) {
  const opened = useRef("");
  useEffect(() => {
    if (step.current !== "chat" || !step.page || busy || !draft.view || !thread.conversationId)
      return;
    if (thread.entries.length || opened.current === thread.conversationId) return;
    opened.current = thread.conversationId;
    void thread.send(hideContacts(opening(event)), { silent: true });
  }, [thread, step.current, step.page, busy, event, draft.view]);
}

function privateCard(account: Account, profile?: ProfileData) {
  const confirmed = profile?.facts.filter((fact) => fact.status === "confirmed") ?? [];
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const offers = confirmed
    .filter((fact) => fact.block === "offers")
    .map((fact) => text(fact.data.title) || fact.text);
  const tags = confirmed.flatMap((fact) =>
    fact.block === "about" && Array.isArray(fact.data.tags)
      ? fact.data.tags.map(text).filter(Boolean)
      : [],
  );
  return {
    id: "me",
    name: profile?.owner.displayName || account.display_name,
    role: text(confirmed.find((fact) => fact.block === "cover")?.data.headline),
    avatar: profile?.owner.avatar?.src,
    tags,
    offers,
  };
}

function publication({ account, draft, publisher, thread, setShare, setViewing }: InterviewState) {
  const published = (next: PublishedDraft) => {
    setViewing(false);
    draft.apply(next);
    window.dispatchEvent(new Event("jiaoji-avatar"));
    markProfileDone(account.id);
    if (!finishHandoff(account.id)) setShare(next);
  };
  const publish = async () => {
    if (!draft.view) return thread.notice("请先加载画像草稿");
    try {
      published(await publisher.publish());
    } catch (failure) {
      thread.notice(errorText(failure));
    }
  };
  return { published, publish };
}

function retryTurn({ thread, event }: InterviewState) {
  const last = thread.entries.at(-1);
  if (last?.kind !== "error") return;
  const sent = thread.entries.findLast((entry) => entry.kind === "me");
  return () => thread.send(sent?.text ?? hideContacts(opening(event)), { silent: true });
}

export function useInterview(context: InterviewContext) {
  const state = useInterviewState(context);
  const { thread, draft } = state;
  useOpening(state);
  const spoken = thread.entries.filter((entry) => entry.kind === "me").length;
  const mine = privateCard(context.account, draft.view?.profile);
  const items = useMemo(
    () => agentItems(thread.entries, undefined, undefined, { apply: draft.apply }),
    [thread.entries, draft.apply],
  );
  return { ...state, spoken, mine, items, retry: retryTurn(state), ...publication(state) };
}

export type Interview = ReturnType<typeof useInterview>;
