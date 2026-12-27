import { useCallback, useState, type ReactNode } from "react";
import { ArrowUpRight, HandHeart, Sparkles } from "lucide-react";
import type { DiscoveryPerson, PersonBrief } from "@jiaoji/schema";
import { PersonDetailDialog } from "../person-detail";
import { cardTitle } from "./choices";
import { cardText } from "./card-data";
import { detailFor, changed } from "./requests";
import { fallback, usePortrait } from "./portrait";
import { useGesture } from "./gesture";
import type { Gesture } from "./deck-state";

type Source = { person: DiscoveryPerson; event: string; returning?: boolean };
export type Viewer = ReturnType<typeof useViewer>;

export function useViewer(source: Source, expire: () => void) {
  const { event, person } = source;
  const [open, show] = useState(false);
  const portrait = usePortrait(source, expire, false);
  const load = useCallback(
    (id: string, key?: string, signal?: AbortSignal) => {
      if (person.id !== id || key !== person.recommendation_id) throw changed();
      return detailFor(event, person, signal);
    },
    [event, person],
  );
  const { data, status } = portrait;
  const info = cardText(person, data);
  return { event, person, info, open, show, portrait, load, available: status === "ready" };
}

function Cover({ view, incoming }: { view: Viewer; incoming?: string }) {
  const { src, reset } = view.portrait;
  return (
    <span className="jd-photo" data-default={src === fallback}>
      <img src={src} alt="" onError={src === fallback ? undefined : reset} draggable={false} />
      {incoming && (
        <span className="jd-inbound">
          <HandHeart size={16} />
          TA 想认识你
        </span>
      )}
      <span className="jd-expand">
        完整画像 <ArrowUpRight size={15} />
      </span>
    </span>
  );
}

function Line({ label, text }: { label: string; text: string }) {
  if (!text) return null;
  return (
    <span className="jd-field">
      <span>{label}</span>
      <span>{text}</span>
    </span>
  );
}

function Facts({ view }: { view: Viewer }) {
  const { info, person } = view;
  return (
    <span className="jd-info">
      <span className="jd-name">
        <strong>{info.name}</strong>
        {info.identity && <span>{info.identity}</span>}
      </span>
      {info.tagline && <span className="jd-oneline">{info.tagline}</span>}
      {info.reason && (
        <span className="jd-reason">
          <b>
            <Sparkles size={15} aria-hidden />
            为什么是 TA · {cardTitle(person.kind)}
          </b>
          <span>{info.reason}</span>
        </span>
      )}
      <Line label="做过" text={info.work} />
      <Line label="能帮忙" text={info.offers} />
      <Line label="想找" text={info.needs} />
    </span>
  );
}

function Checking({ view }: { view: Viewer }) {
  if (view.portrait.status === "checking")
    return (
      <p className="jd-notice" role="status">
        正在核对本场推荐…
      </p>
    );
  return (
    <p className="jd-notice" role="alert">
      暂时无法核对这条推荐。
      <button className="jd-link" onClick={view.portrait.retry}>
        重试
      </button>
    </p>
  );
}

type FaceProps = {
  view: Viewer;
  incoming?: string;
  slide?: (side: Gesture) => void;
  locked?: boolean;
};
export function CardFace({ view, incoming, slide, locked }: FaceProps) {
  const { available, person, info, open, show, portrait } = view;
  const events = useGesture(
    !!slide && available && !locked && !open,
    (side) => slide?.(side),
    () => show(true),
  );
  return (
    <article
      ref={portrait.card}
      className="jd-face"
      data-match={available ? person.kind : undefined}
    >
      {available ? (
        <button
          className="jd-summary"
          type="button"
          disabled={locked}
          aria-label={`看${info.name}的完整画像`}
          {...events}
        >
          <Cover view={view} incoming={incoming} />
          <Facts view={view} />
          {slide && (
            <>
              <span className="jd-stamp jd-like" aria-hidden>
                想认识
              </span>
              <span className="jd-stamp jd-pass" aria-hidden>
                跳过
              </span>
            </>
          )}
        </button>
      ) : (
        <Checking view={view} />
      )}
    </article>
  );
}

export function FullProfile({
  view,
  slot,
  inTeam,
}: {
  view: Viewer;
  slot?: ReactNode;
  inTeam?: boolean;
}) {
  const { event, person, info, show, open, portrait, load, available } = view;
  if (!open || !available) return null;
  const brief: PersonBrief = {
    id: person.id,
    name: info.name,
    tags: [],
    tagline: info.tagline,
    recommendation_id: person.recommendation_id,
  };
  return (
    <PersonDetailDialog
      onUnavailable={portrait.fail}
      eventId={event}
      person={brief}
      actionSlot={slot}
      actions={{}}
      load={load}
      onClose={() => show(false)}
      returnLabel={inTeam ? "回到队伍找人" : "回到刷卡片"}
    />
  );
}

export function ReviewCard({ source, refresh }: { source: Source; refresh: () => void }) {
  const [stale, hide] = useState(false);
  const expire = useCallback(() => hide(true), []);
  const view = useViewer(source, expire);
  if (stale)
    return (
      <p role="status" className="jd-notice">
        这条记录已不可见。
        <button className="jd-link" onClick={refresh}>
          刷新
        </button>
      </p>
    );
  return (
    <>
      <CardFace view={view} />
      <FullProfile view={view} />
    </>
  );
}
