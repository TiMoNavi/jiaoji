import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Snapshot<T> = {
  data?: T;
  error?: string;
  errorCode?: ApiFailure["code"];
  loading?: boolean;
  login?: boolean;
};

function failed<T>(error: unknown, previous?: T): Snapshot<T> {
  const reason = error instanceof ApiFailure ? error.code : "network";
  const denied = ["unauthorized", "forbidden", "not_found", "gone"].includes(reason);
  return {
    data: denied ? undefined : previous,
    error: errorText(error),
    errorCode: reason,
    login: reason === "unauthorized",
  };
}

type Source<T> = string | ((signal: AbortSignal) => Promise<T>);
type Show<T> = React.Dispatch<React.SetStateAction<Snapshot<T>>>;

function fetchResource<T>(source: Source<T>, request: AbortController, timeout: number) {
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]);
  return typeof source === "string" ? api<T>(source, "GET", undefined, signal) : source(signal);
}

/** 接连收到通知时先展示已完成的读取，再合并补读一次，避免活动高峰一直读不到数据。 */
export function resourceReader<T>(source: Source<T>, show: Show<T>, timeout = 15_000) {
  let request: AbortController | undefined;
  let again = false;
  function stop() {
    request?.abort();
    request = undefined;
    again = false;
  }
  async function read(quiet: boolean) {
    if (quiet && request) {
      again = true;
      return;
    }
    stop();
    const controller = new AbortController();
    request = controller;
    if (!quiet) show((previous) => ({ data: previous.data, loading: true }));
    try {
      const data = await fetchResource(source, controller, timeout);
      if (request === controller) show({ data });
    } catch (error) {
      if (request === controller) show((previous) => failed(error, previous.data));
    } finally {
      if (request === controller) {
        request = undefined;
        if (again) void read(true);
      }
    }
  }
  function replace(data: T) {
    // 已发出的读请求可能包含别处更新。丢掉旧响应，保留这一次补读。
    const interrupted = !!request;
    stop();
    show({ data });
    if (interrupted) void read(true);
  }
  return { load: () => read(false), refresh: () => read(true), stop, replace };
}

export function useResource<T>(source: Source<T>, timeout = 15_000) {
  const [state, show] = useState<Snapshot<T>>({ loading: true });
  const reader = useMemo(() => resourceReader(source, show, timeout), [source, timeout]);
  useEffect(() => {
    void reader.load();
    return reader.stop;
  }, [reader]);
  const deny = useCallback(
    (error: string) => {
      reader.stop();
      show({ error });
    },
    [reader],
  );
  return { ...state, ...reader, deny };
}

export function useCommand() {
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => () => active.current?.abort(), []);
  function clear() {
    setIssue("");
    setNotice("");
  }
  async function run<T>(
    path: string,
    method: string,
    body: unknown,
    accept: (value: T) => void,
    success = "",
    handleFailure?: (failure: unknown) => boolean,
  ) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    clear();
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]);
      const data = await api<T>(path, method, body, signal);
      if (!controller.signal.aborted) {
        accept(data);
        setNotice(success);
      }
    } catch (failure) {
      if (!controller.signal.aborted && !handleFailure?.(failure)) setIssue(errorText(failure));
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return { busy, issue, notice, run, clear };
}
