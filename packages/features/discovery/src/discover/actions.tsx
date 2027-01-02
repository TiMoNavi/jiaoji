import { useCallback, useLayoutEffect, useState } from "react";
import { Expand, Undo2, X } from "lucide-react";
import type { DiscoveryPerson } from "@jiaoji/schema";
import { CloudAsk } from "./cloud";
import type { Desk } from "./deck";
import { CardFace, PreviewCard, useViewer, type Viewer } from "./people";
import { useEventProfile } from "@jiaoji/web-kit/contacts";
import { loadAuthorized } from "../person-access";
import { Explanation } from "../comparison";
import { useInvitation } from "./invitation";
import { reactTo } from "./requests";
import { revoked } from "./portrait";
import { errorText } from "@jiaoji/api-client";

function useKnown({ hand, event }: Desk, view: Viewer, close: () => void) {
  const [saving, wait] = useState(false);
  const [error, notice] = useState("");
  async function mark() {
    if (saving) return;
    wait(true);
    notice("");
    try {
      await reactTo(event, view.person, "known");
      hand.known(view.person.id);
      hand.notify("已标记认识，本场不再推荐。");
      close();
    } catch (error) {
      if (revoked(error)) {
        view.portrait.fail(error);
        close();
      } else notice(errorText(error));
    } finally {
      wait(false);
    }
  }
  return { saving, error, mark };
}

function useIntent(desk: Desk, view: Viewer) {
  const { event, mail, requests, skip, hand, drawer } = desk;
  const person = { ...view.person, display_name: view.info.name, card: view.portrait.data };
  const blocked = drawer || requests.busy || !view.available;
  const ready = !!mail.items && !blocked;
  const want = () => {
    if (!ready) return;
    view.show(false);
    hand.dismiss();
    requests.want(person);
  };
  return {
    event,
    person,
    blocked,
    ready,
    skip,
    want,
    expand: () => view.show(true),
  };
}
type Intent = ReturnType<typeof useIntent>;

export function Undo({ desk, disabled }: { desk: Desk; disabled?: boolean }) {
  const { requests, hand, previous } = desk;
  const enabled = hand.state.last?.action === "skip" || hand.state.last?.action === "defer";
  return (
    <button
      type="button"
      className="jd-circle"
      aria-label="撤回上一张"
      title="撤回上一张"
      disabled={disabled || !enabled || requests.busy}
      onClick={previous}
    >
      <Undo2 size={21} />
    </button>
  );
}

type CardIntent = Pick<Intent, "blocked" | "ready" | "skip" | "want" | "expand">;
export function Buttons({
  desk,
  intent,
  label = "想认识",
}: {
  desk: Desk;
  intent: CardIntent;
  label?: string;
}) {
  return (
    <div className="jd-act">
      <Undo desk={desk} disabled={intent.blocked} />
      <button
        type="button"
        className="jd-circle"
        aria-label="先跳过"
        title="先跳过"
        disabled={intent.blocked}
        onClick={intent.skip}
      >
        <X size={25} />
      </button>
      <button type="button" className="jd-yes" disabled={!intent.ready} onClick={intent.want}>
        {label}
      </button>
      <button
        type="button"
        className="jd-circle"
        aria-label="完整画像"
        title="完整画像"
        disabled={!intent.ready}
        onClick={intent.expand}
      >
        <Expand size={21} />
      </button>
    </div>
  );
}

function ProfileButtons({ desk, view, close }: { desk: Desk; view: Viewer; close: () => void }) {
  const known = useKnown(desk, view, close);
  return (
    <div className="jd-detail-actions">
      <button
        type="button"
        className="jd-link"
        disabled={known.saving || !desk.mail.items}
        onClick={known.mark}
      >
        {known.saving ? "记录中…" : "已认识"}
      </button>
      {known.error && <p role="alert">{known.error}</p>}
    </div>
  );
}

function Instructions() {
  return (
    <div className="jd-instructions">
      <strong>左右滑，看看今天有谁</strong>
      <p>左滑跳过，对方不会知道。右滑写申请，点“发送申请”才会发出。</p>
      <p>
        <kbd>←</kbd>
        <kbd>→</kbd> 也可以用方向键
      </p>
    </div>
  );
}
export function RequestStatus({ mail }: { mail: Desk["mail"] }) {
  return (
    <>
      {!mail.items && !mail.error && (
        <p className="jd-policy" role="status">
          正在核对本场来信…
        </p>
      )}
      {mail.error && (
        <p role="alert">
          暂时无法核对请求。
          <button className="jd-link" onClick={mail.refresh}>
            重试
          </button>
        </p>
      )}
    </>
  );
}

function Tools({ desk, intent, view }: { desk: Desk; intent: Intent; view: Viewer }) {
  const { page, hand, mail, talk } = desk;
  const coach = useInvitation(
    page.reader,
    talk && intent.ready && !view.open && !hand.state.seen.length,
  );
  const dismiss = useCallback(() => {
    hand.dismiss();
    coach.close();
  }, [hand.dismiss, coach.close]);
  return (
    <div className="jd-side">
      <Instructions />
      <Buttons desk={desk} intent={intent} />
      <p className="jd-policy">右滑写申请，点“发送申请”才发出。左滑跳过，TA 不会知道。</p>
      <RequestStatus mail={mail} />
      {talk && !view.open && !desk.drawer && (
        <div className="jd-cloud-slot">
          <CloudAsk
            event={intent.event}
            person={intent.person}
            onPlanet={desk.planet}
            onWant={intent.want}
            onNote={intent.expand}
            nudge={hand.state.nudge}
            coach={coach.coach}
            disabled={!intent.ready}
            onDismiss={dismiss}
          />
        </div>
      )}
    </div>
  );
}

type CandidateProps = { desk: Desk; person: DiscoveryPerson };

function useExpiredCard({ desk, person }: CandidateProps) {
  const reader = useEventProfile();
  const { expired } = reader;
  const { event, hand } = desk;
  useLayoutEffect(() => {
    if (
      expired?.eventId === event &&
      expired.targetId === person.id &&
      expired.recommendationId === person.recommendation_id
    )
      hand.expire();
  }, [expired, event, person, hand.expire]);
  return reader;
}

function useCandidate({ desk, person }: CandidateProps) {
  const { page, hand, event } = desk;
  const returning =
    page.returning ||
    hand.restored ||
    (!!page.deliveredAt && Date.now() - page.deliveredAt >= 30000);
  const view = useViewer({ event, person, returning }, hand.expire);
  const reader = useExpiredCard({ desk, person });
  function show(open: boolean) {
    if (!open || !view.available) return;
    reader.open({
      source: {
        ref: { eventId: event, targetId: person.id, recommendationId: person.recommendation_id },
        read: (signal) => loadAuthorized({ eventId: event, person, load: view.load }, signal),
      },
      revoked,
      onChange: desk.mail.refresh,
      initial: (
        <div className="pp-initial">
          <PreviewCard view={view} />
        </div>
      ),
      extra: (close) => <ProfileButtons desk={desk} view={view} close={close} />,
      details: (detail) => (
        <div className="pp">
          <Explanation detail={detail} />
        </div>
      ),
    });
  }
  return { ...view, show, open: reader.showing };
}

export function Candidate({ desk, person }: CandidateProps) {
  const view = useCandidate({ desk, person });
  const intent = useIntent(desk, view);
  return (
    <>
      <CardFace
        view={view}
        locked={intent.blocked}
        slide={(side) => (side === "skip" ? intent.skip() : intent.want())}
      />
      {view.available && <Tools desk={desk} intent={intent} view={view} />}
    </>
  );
}
