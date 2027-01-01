import { CloudState } from "@jiaoji/web-kit/sky";
import { useEffect, useState, type ReactNode } from "react";
import { ApiFailure, errorText } from "@jiaoji/api-client";
import type { Participant } from "./data";
import { registrationContext, refreshSelf, withoutPrefill, type AdmissionContext } from "./context";

type Props = { participant: Participant; children: (source: AdmissionContext) => ReactNode };

function blocked(error: unknown) {
  return (
    error instanceof ApiFailure &&
    ["unauthorized", "forbidden", "not_found", "gone"].includes(error.code)
  );
}

function useSource({ eventId, code }: Participant) {
  const [source, setSource] = useState<AdmissionContext>();
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    registrationContext({ eventId, code }).then(
      (result) => {
        if (current) setSource(result);
      },
      (failure) => {
        if (current) setError(failure);
      },
    );
    return () => {
      current = false;
    };
  }, [eventId, code, attempt]);
  const retry = () => {
    setError(undefined);
    setAttempt(attempt + 1);
  };
  const manual = () => {
    setError(undefined);
    setSource(withoutPrefill);
  };
  return { source, setSource, error, setError, retry, manual };
}

function useAccountRefresh(state: ReturnType<typeof useSource>) {
  const { source, setSource, setError } = state;
  const id = source?.account?.id;
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!id) return;
    let current = true;
    async function read() {
      if (document.hidden || !id) return;
      try {
        const identity = await refreshSelf(id);
        if (!current) return;
        setSource((previous) => previous && { ...previous, ...identity });
        setNotice("");
      } catch (error) {
        if (!current) return;
        if (blocked(error)) setError(error);
        else setNotice("个人资料未能刷新。请检查连接后重新打开报名页。");
      }
    }
    document.addEventListener("visibilitychange", read);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", read);
    };
  }, [id, setSource, setError]);
  return notice;
}

export function Sources({ participant, children }: Props) {
  const state = useSource(participant);
  const notice = useAccountRefresh(state);
  const { error, source } = state;
  if (error)
    return (
      <div className="en-stack">
        <p className="ev-error" role="alert">
          {errorText(error)}
        </p>
        {!blocked(error) && (
          <div className="en-actions">
            <button className="ev-primary" type="button" onClick={state.retry}>
              重试读取资料
            </button>
            <button className="ev-ghost" type="button" onClick={state.manual}>
              不带入，手动填写
            </button>
          </div>
        )}
      </div>
    );
  if (!source)
    return (
      <CloudState compact role="status">
        正在核对你之前填过的资料…
      </CloudState>
    );
  return (
    <>
      {notice && (
        <p className="ev-error" role="alert">
          {notice}
        </p>
      )}
      {children(source)}
    </>
  );
}
