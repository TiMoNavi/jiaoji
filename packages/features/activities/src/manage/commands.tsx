import { Cloud } from "@jiaoji/web-kit/sky";
import { ApiFailure, errorText } from "@jiaoji/api-client";
import { useEffect, useRef, useState } from "react";
import type { Run } from "../activity-types";
import { actionSender, request } from "./network";

export function useRead<T>(path: string | null, refresh?: number, revision?: number) {
  const [round, setRound] = useState(0);
  const [snapshot, setSnapshot] = useState<{ path: string; value?: T; error?: string }>();
  useEffect(() => {
    if (!path) {
      setSnapshot(undefined);
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load(url: string) {
      try {
        const value = await request<T>(url);
        if (!stopped) setSnapshot({ path: url, value });
      } catch (error) {
        if (!stopped) setSnapshot({ path: url, error: errorText(error) });
      }
      if (!stopped && refresh) timer = setTimeout(() => void load(url), refresh);
    }
    void load(path);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [path, round, refresh, revision]);
  const current = snapshot?.path === path ? snapshot : null;
  return { value: current?.value, error: current?.error, retry: () => setRound((n) => n + 1) };
}

export function useWrite(refresh: () => Promise<unknown>, notify?: () => void) {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [saved, setSaved] = useState(false);
  const run: Run = async (task) => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setFailure("");
    setSaved(false);
    try {
      await task();
      await refresh();
      notify?.();
      setSaved(true);
      return true;
    } catch (reason) {
      setFailure(writeFailure(reason));
      await refresh();
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return {
    busy,
    failure,
    saved,
    run,
    clear: () => {
      setFailure("");
      setSaved(false);
    },
  };
}

export function useCommand(eventId: string, activityId: string, run: Run) {
  const [send] = useState(actionSender);
  return (action: string, input: unknown) => run(() => send(eventId, activityId, action, input));
}

export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function Feedback({ write }: { write: ReturnType<typeof useWrite> }) {
  const { busy, failure, saved, clear } = write;
  if (!busy && !failure && !saved) return null;
  return (
    <div className="ec-response" role={failure ? "alert" : "status"} data-failed={!!failure}>
      <Cloud className="ec-response-cloud" pose={busy ? "sleep" : failure ? "find" : "cheer"} />
      <span>{busy ? "正在保存…" : failure || "操作已保存"}</span>
      {!busy && (
        <button type="button" className="ap-link" onClick={clear}>
          知道了
        </button>
      )}
    </div>
  );
}

export function useDraft<T>(value: T) {
  const [edit, setEdit] = useState<{ version: string; draft: T }>();
  const version = JSON.stringify(value);
  const changed = !!edit && JSON.stringify(edit.draft) !== version;
  useEffect(() => {
    if (edit && !changed) setEdit(undefined);
  }, [edit, changed]);
  return {
    draft: edit?.draft ?? value,
    changed,
    stale: changed && edit?.version !== version,
    change: (draft: T) => setEdit({ version: edit?.version ?? version, draft }),
    reset: () => setEdit(undefined),
  };
}

export function Discard({ stale, reset }: { stale: boolean; reset: () => void }) {
  return (
    <>
      {stale && <span role="alert">设置已更新，请核对最新内容再修改。</span>}
      <button type="button" className="ev-ghost" onClick={reset}>
        {stale ? "读取最新设置" : "放弃修改"}
      </button>
    </>
  );
}

function writeFailure(reason: unknown) {
  const hint =
    reason instanceof ApiFailure && reason.code === "network" ? "。请先核对最新记录，再重试。" : "";
  return errorText(reason) + hint;
}
