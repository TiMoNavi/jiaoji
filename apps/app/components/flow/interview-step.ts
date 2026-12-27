import { useCallback, useEffect, useRef, useState } from "react";
import type { ProfileFirstStep, SaveProfileFirstStep } from "@jiaoji/schema";
import { errorText } from "@jiaoji/api-client";
import { firstStage, loadFirstStep, saveFirstStep, type Stage } from "@/lib/interview-first";
import type { useProfileDraft } from "@jiaoji/feature-profile/use-draft";
import { OPEN_EVENT, interviewStepKey, type ThreadChange } from "@jiaoji/web-kit/lib/threads";

function restored(key: string) {
  try {
    const steps = new URLSearchParams(window.location.search).getAll("step");
    if (steps.length === 1 && steps[0] === "review") return "review";
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function usePosition(scope: string) {
  const [stage, setStage] = useState<Stage>();
  const open = useCallback(
    (next: Stage) => {
      setStage(next);
      try {
        const current = new URL(window.location.href);
        if (current.searchParams.get("step") === "review" && next !== "review") {
          current.searchParams.delete("step");
          window.history.replaceState(window.history.state, "", current);
        }
        // 本机只记当前位置。材料选择、文字、确认状态都以本人服务端草稿为准。
        sessionStorage.setItem(scope, next);
      } catch {
        // 无痕窗口可以继续制作，重开时按草稿恢复。
      }
    },
    [scope],
  );
  useEffect(() => {
    const selected = (event: Event) => {
      const change = (event as CustomEvent<ThreadChange>).detail;
      if (
        change.selected &&
        change.module === "profile" &&
        interviewStepKey(change.scope, change.eventId) === scope
      )
        open("chat");
    };
    window.addEventListener(OPEN_EVENT, selected);
    return () => window.removeEventListener(OPEN_EVENT, selected);
  }, [scope, open]);
  return { stage, open };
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

export function useInterviewStep(
  scope: string,
  draft: Draft,
  conversation: boolean,
  eventId?: string,
) {
  const first = useFirstStep(draft.view?.draft_version, eventId);
  const { stage, open } = usePosition(scope);
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const [saved] = useState(() => restored(scope));
  const initial = firstStage(first.page, saved, conversation);
  const ready = !!first.page || !!first.error;
  const current = stage ?? (ready ? initial : undefined);
  const save = async (input: SaveProfileFirstStep, next: Stage) => {
    if (writing.current) return;
    if (draft.view?.draft_version !== input.draft_version)
      throw new Error("草稿已更新，请重新读取后核对。");
    writing.current = true;
    setSaving(true);
    try {
      const result = await saveFirstStep(input, eventId);
      first.update(result);
      open(next);
      await draft.refresh();
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };
  return { ...first, current, open, save, saving };
}
