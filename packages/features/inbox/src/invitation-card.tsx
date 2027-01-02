import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiFailure } from "@jiaoji/api-client";
import { reviewVisible } from "@jiaoji/web-kit/lib/visible-review";
import { invitationSource, readInvitation, type Invitation } from "./invitation";
import type { Row } from "./rows";
import { observeViewport } from "./exposure";

type Result = { key: string; view?: Invitation; retry?: boolean };

type Source = Parameters<typeof readInvitation>[0];
type Display = (result?: Result) => void;

function review(source: Source, show: Display) {
  const key = source.path;
  return reviewVisible({
    read: (signal) => readInvitation(source, signal),
    accept(view) {
      show({ key, view });
      return true;
    },
    conceal: () => show(),
    fail(error) {
      const denied =
        error instanceof ApiFailure &&
        ["gone", "unauthorized", "forbidden", "not_found", "conflict"].includes(error.code);
      show({ key, retry: !denied });
    },
  });
}

export function watchInvitation(node: HTMLElement, source: Source, show: Display) {
  let stop: (() => void) | undefined;
  let active = true;
  const disconnect = observeViewport(node, (visible) => {
    if (!active) return;
    if (visible) stop ??= review(source, show);
    else if (stop) {
      stop();
      stop = undefined;
      // 移除正文时保留原高度，避免列表跳动导致同一项反复重读。
      node.style.minHeight = node.offsetHeight + "px";
      show();
    }
  });
  return () => {
    active = false;
    disconnect();
    stop?.();
  };
}

export function useInvitation(row: Row) {
  const marker = useRef<HTMLDivElement>(null);
  const [result, show] = useState<Result>();
  const [attempt, retry] = useState(0);
  const { peer, incoming, path, recommendation } = invitationSource(row) ?? {};
  useEffect(() => {
    const node = marker.current;
    if (!node || !path || !peer || incoming === undefined || recommendation === undefined) return;
    return watchInvitation(node, { peer, incoming, path, recommendation }, show);
  }, [path, peer, incoming, recommendation, attempt]);
  const current = result?.key === path ? result : undefined;
  useLayoutEffect(() => {
    if (current) marker.current?.style.removeProperty("min-height");
  }, [current]);
  return {
    marker,
    view: current?.view,
    pending: !!path && !current,
    retry: current?.retry ? () => retry((value) => value + 1) : undefined,
  };
}

function Summary({ view }: { view: Invitation }) {
  const details = [
    { label: "做过", items: view.work },
    { label: "能帮忙", items: view.offers },
    { label: "想找", items: view.needs },
  ].filter((item) => item.items.length);
  return (
    <>
      {view.identity.length > 0 && <p className="mail-identity">{view.identity.join(" · ")}</p>}
      {view.tagline && <p className="mail-tagline">{view.tagline}</p>}
      {details.length > 0 && (
        <dl className="mail-details">
          {details.map(({ label, items }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{items.join("、")}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

export function InvitationCard({ row }: { row: Row }) {
  const { marker, view, pending, retry } = useInvitation(row);
  return (
    <div ref={marker} className="mail-intro-card">
      {pending && <small role="status">正在核对本场卡片…</small>}
      {view && <Summary view={view} />}
      {retry && (
        <small>
          卡片暂时打不开。
          <button type="button" className="mail-link" onClick={retry}>
            重试
          </button>
        </small>
      )}
    </div>
  );
}
