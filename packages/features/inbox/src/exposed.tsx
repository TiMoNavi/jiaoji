import { useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Row } from "./rows";
import type { Tab } from "./route";
import { exposureKey, recheckExposure, watchExposure } from "./exposure";

type Props = { row: Row; tab: Tab; delayed?: boolean; children: ReactNode };

export function Exposed({ row, tab, delayed, children }: Props) {
  const marker = useRef<HTMLDivElement>(null);
  const key = exposureKey(row, tab);
  const [result, set] = useState<{ key: string; allowed: boolean }>();
  const check = useEffectEvent((signal: AbortSignal) => recheckExposure(row, tab, signal));
  useLayoutEffect(() => {
    const node = marker.current;
    if (!node) return;
    return watchExposure(node, {
      initial: !delayed,
      check: (signal) => check(signal),
      show: (allowed) => set(allowed === undefined ? undefined : { key, allowed }),
    });
  }, [key, delayed]);
  const allowed = result?.key === key ? result.allowed : undefined;
  useLayoutEffect(() => {
    if (allowed !== undefined) marker.current?.style.removeProperty("min-height");
  }, [allowed]);
  return (
    <div ref={marker} data-message="">
      {allowed === undefined ? (
        <small role="status">正在核对申请和授权…</small>
      ) : allowed ? (
        children
      ) : (
        <small role="alert">暂时无法确认当前授权，请刷新收件箱。</small>
      )}
    </div>
  );
}
