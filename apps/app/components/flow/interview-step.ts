import { useCallback, useEffect, useRef, useState } from "react";
import type { ProfileFirstStep, SaveProfileFirstStep } from "@jiaoji/schema";
import { errorText } from "@jiaoji/api-client";
import { loadFirstStep, saveFirstStep } from "@/lib/interview-first";
import { nextSteps, openStep, profileGaps, restoreSteps, type Stage } from "@/lib/interview-plan";
import type { useProfileDraft } from "@jiaoji/feature-profile/use-draft";
import { OPEN_EVENT, interviewStepKey, type ThreadChange } from "@jiaoji/web-kit/lib/threads";

function restored(key: string): Stage[] {
  const steps = new URLSearchParams(window.location.search).getAll("step");
  const direct = steps.length === 1 && steps[0] === "review";
  try {
    return restoreSteps(
      sessionStorage.getItem(key),
      sessionStorage.getItem(key + ":trail"),
      direct,
    );
  } catch {
    return restoreSteps(null, null, direct);
  }
}

function remember(scope: string, path: Stage[]) {
  const current = path.at(-1)!;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get("step") === "review" && current !== "review") {
      url.searchParams.delete("step");
      window.history.replaceState(window.history.state, "", url);
    }
    // 只记走过的步骤，不把回答、报名资料或本场需要放进浏览器存储。
    sessionStorage.setItem(scope, current);
    sessionStorage.setItem(scope + ":trail", path.join(","));
  } catch {
    // 无痕窗口仍可从服务端草稿恢复已保存的内容。
  }
}

function usePosition(scope: string, allowNeed: boolean) {
  const [saved, setSaved] = useState(() => restored(scope));
  const [requestedChat, request] = useState(false);
  const path = allowNeed ? saved : saved.filter((item) => item !== "need");
  const current = path.at(-1)!;
  const change = useCallback(
    (next: Stage[], chat = false) => {
      setSaved(next);
      request(chat);
      remember(scope, next);
    },
    [scope],
  );
  const open = (next: Stage) => change(openStep(path, next), next === "chat");
  const back = () => change(path.slice(0, -1));
  useEffect(() => {
    const selected = (event: Event) => {
      const item = (event as CustomEvent<ThreadChange>).detail;
      if (
        item.selected &&
        item.module === "profile" &&
        interviewStepKey(item.scope, item.eventId) === scope
      )
        change(["welcome", "chat"]);
    };
    window.addEventListener(OPEN_EVENT, selected);
    return () => window.removeEventListener(OPEN_EVENT, selected);
  }, [scope, change]);
  return { current, path, open, back, requestedChat };
}

type Draft = ReturnType<typeof useProfileDraft>;

function useFirstStep(version: number | undefined, eventId?: string) {
  const [page, setPage] = useState<ProfileFirstStep | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const retry = () => setReload((value) => value + 1);
  useEffect(() => {
    if (version === undefined) return;
    const owner = new AbortController();
    pending.current = owner;
    const signal = AbortSignal.any([owner.signal, AbortSignal.timeout(15000)]);
    void loadFirstStep(signal, eventId).then(
      (next) => {
        if (owner.signal.aborted) return;
        setPage(next);
        setError("");
      },
      (failure) => {
        if (!owner.signal.aborted) setError(errorText(failure));
      },
    );
    return () => owner.abort();
  }, [version, reload, eventId]);
  function update(next: ProfileFirstStep) {
    pending.current?.abort();
    setPage(next);
    setError("");
  }
  return { page, error, retry, update };
}

function useSaveStep(first: ReturnType<typeof useFirstStep>, draft: Draft, eventId?: string) {
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const save = async (input: SaveProfileFirstStep) => {
    if (writing.current) return false;
    if (draft.view?.draft_version !== input.draft_version)
      throw new Error("草稿已更新，请重新读取后核对。");
    writing.current = true;
    setSaving(true);
    try {
      const result = await saveFirstStep(input, eventId);
      first.update(result);
      await draft.refresh();
      return true;
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };
  return { save, saving };
}

export function useInterviewStep(
  scope: string,
  draft: Draft,
  allowNeed: boolean,
  askNeed: boolean,
  eventId?: string,
) {
  const first = useFirstStep(draft.view?.draft_version, eventId);
  const position = usePosition(scope, allowNeed);
  const saving = useSaveStep(first, draft, eventId);
  const gaps = first.page && draft.view && profileGaps(first.page, draft.view, askNeed);
  const upcoming = gaps ? nextSteps(position.path, gaps) : [];
  const next = () => position.open(upcoming[0] ?? "review");
  const index = position.path.length;
  return { ...first, ...position, ...saving, gaps, next, index, total: index + upcoming.length };
}
