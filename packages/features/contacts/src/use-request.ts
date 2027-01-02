import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";

type Read<T> = (signal: AbortSignal) => Promise<T>;

export function useRequest<T>() {
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [value, setValue] = useState<T>();
  const run = useCallback(async (read: Read<T>) => {
    if (active.current) return;
    const operation = new AbortController();
    active.current = operation;
    setBusy(true);
    setError("");
    setValue(undefined);
    try {
      const next = await read(operation.signal);
      if (!operation.signal.aborted) setValue(next);
    } catch (issue) {
      if (!operation.signal.aborted) setError(errorText(issue));
    } finally {
      if (active.current === operation) {
        active.current = null;
        setBusy(false);
      }
    }
  }, []);
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );
  return { run, value, busy, error };
}
