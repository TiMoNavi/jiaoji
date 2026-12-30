import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { useCallback, useEffect, useRef, useState } from "react";

type Snapshot<T> = { data?: T; error?: string; loading?: boolean; login?: boolean };

function failed<T>(error: unknown, previous?: T): Snapshot<T> {
  const reason = error instanceof ApiFailure ? error.code : "network";
  const denied = ["unauthorized", "forbidden", "not_found", "gone"].includes(reason);
  return {
    data: denied ? undefined : previous,
    error: errorText(error),
    login: reason === "unauthorized",
  };
}

/** 编辑成功后立即换成服务端返回的新版本。旧的读取结果不能盖过它。 */
export function useResource<T>(path: string) {
  const [state, show] = useState<Snapshot<T>>({ loading: true });
  const request = useRef<AbortController | null>(null);
  const again = useRef(false);
  const replace = useCallback((data: T) => {
    request.current?.abort();
    request.current = null;
    again.current = false;
    show({ data });
  }, []);
  const read = useResourceReader<T>(path, show, request, again);
  const load = useCallback(() => read(false), [read]);
  const refresh = useCallback(() => read(true), [read]);
  useEffect(() => {
    void load();
    return () => {
      again.current = false;
      request.current?.abort();
    };
  }, [load]);
  return { ...state, load, refresh, replace };
}

function useResourceReader<T>(
  path: string,
  show: React.Dispatch<React.SetStateAction<Snapshot<T>>>,
  request: React.RefObject<AbortController | null>,
  again: React.RefObject<boolean>,
) {
  return useCallback(
    async function update(quiet: boolean): Promise<void> {
      if (quiet && request.current && !request.current.signal.aborted) {
        again.current = true;
        return;
      }
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      if (!quiet) show((previous) => ({ data: previous.data, loading: true }));
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
      try {
        const data = await api<T>(path, "GET", undefined, signal);
        if (!controller.signal.aborted) show({ data });
      } catch (error) {
        if (!controller.signal.aborted)
          show((previous) => failed(error, quiet ? previous.data : undefined));
      } finally {
        if (request.current === controller) {
          request.current = null;
          if (again.current && !controller.signal.aborted) {
            again.current = false;
            void update(true);
          }
        }
      }
    },
    [path, show, request, again],
  );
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
