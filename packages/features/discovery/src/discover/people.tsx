import { useCallback, useState, type ReactNode } from "react";
import { PersonSheet } from "@jiaoji/blocks";
import type { DiscoveryPerson, PersonBrief } from "@jiaoji/schema";
import { PersonDetailDialog } from "../person-detail";
import { cardTitle } from "./choices";
import { cardText } from "./card-data";
import { detailFor, changed } from "./requests";
import { fallback, usePortrait } from "./portrait";
import { useGesture } from "./gesture";
import type { Gesture } from "./deck-state";

// 只缩放内置卡通图。活动照片必须仍由原地址逐次检查访问许可。
const defaultPortrait = "/_next/image?url=%2Favatars%2Fdefault-rect.png&w=256&q=75";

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
  return {
    event,
    person,
    info,
    open,
    show: (visible: boolean) => show(visible),
    portrait,
    load,
    available: status === "ready",
  };
}

export function PreviewCard({ view }: { view: Viewer }) {
  const { portrait, info, person } = view;
  return (
    <PersonSheet
      name={info.name}
      card={info.fields}
      avatar={portrait.src === fallback ? defaultPortrait : portrait.src}
      reason={info.reason}
      reasonTitle={cardTitle(person.kind)}
    />
  );
}
function FaceContent({ view, slide }: FaceProps) {
  return (
    <>
      <PreviewCard view={view} />
      <span className="jd-expand">完整画像 ↗</span>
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
    </>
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
  slide?: (side: Gesture) => void;
  locked?: boolean;
};
export function CardFace({ view, slide, locked }: FaceProps) {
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
          <FaceContent view={view} slide={slide} />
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
  onChange,
}: {
  view: Viewer;
  slot?: ReactNode;
  inTeam?: boolean;
  onChange?: () => void;
}) {
  const { event, person, info, show, open, portrait, load, available } = view;
  if (!open || !available) return null;
  const brief: PersonBrief = {
    id: person.id,
    name: info.name,
    tags: [],
    tagline: info.fields.tagline,
    recommendation_id: person.recommendation_id,
  };
  return (
    <PersonDetailDialog
      onUnavailable={portrait.fail}
      onChange={onChange}
      preview={
        <div className="pp-initial">
          <PreviewCard view={view} />
        </div>
      }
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
