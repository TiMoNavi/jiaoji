import { useEffect, useRef, useState } from "react";
import { ApiFailure } from "@jiaoji/api-client";
import { reviewVisible } from "@jiaoji/web-kit/lib/visible-review";
import { invitationSource, readInvitation, type Invitation } from "./invitation";
import type { Row } from "./rows";

type Result = { key: string; view?: Invitation; retry?: boolean };

function observe(element: HTMLElement, read: () => () => void) {
  if (typeof IntersectionObserver === "undefined") return read();
  let stop: (() => void) | undefined;
  let active = true;
  const observer = new IntersectionObserver((entries) => {
    if (!active) return;
    if (entries.at(-1)?.isIntersecting) stop ??= read();
    else {
      stop?.();
      stop = undefined;
    }
  });
  observer.observe(element);
  return () => {
    active = false;
    observer.disconnect();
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
    return observe(node, () => {
      return reviewVisible({
        read: (signal) => readInvitation({ peer, incoming, path, recommendation }, signal),
        accept(view) {
          show({ key: path, view });
          return true;
        },
        conceal: () => show(undefined),
        fail(error) {
          const denied =
            error instanceof ApiFailure &&
            ["gone", "unauthorized", "forbidden", "not_found", "conflict"].includes(error.code);
          show({ key: path, retry: !denied });
        },
      });
    });
  }, [path, peer, incoming, recommendation, attempt]);
  const current = result?.key === path ? result : undefined;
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
      {view.reason && (
        <div className="mail-reason">
          <strong>为什么是 TA</strong>
          <p>{view.reason}</p>
        </div>
      )}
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
