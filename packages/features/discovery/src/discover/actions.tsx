import { useCallback, useState } from "react";
import { Expand, Undo2, X } from "lucide-react";
import type { DiscoveryPerson } from "@jiaoji/schema";
import { CloudAsk } from "./cloud";
import type { Desk } from "./deck";
import { CardFace, FullProfile, useViewer, type Viewer } from "./people";
import { useInvitation } from "./invitation";
import { reactTo } from "./requests";
import { revoked } from "./portrait";
import { errorText } from "@jiaoji/api-client";

function useKnown({ hand, event }: Desk, view: Viewer) {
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
    } catch (error) {
      if (revoked(error)) view.portrait.fail(error);
      else notice(errorText(error));
    } finally {
      wait(false);
    }
  }
  return { saving, error, mark };
}

function useIntent(desk: Desk, view: Viewer) {
  const { event, mail, requests, skip, hand, drawer } = desk;
  const person = { ...view.person, display_name: view.info.name, card: view.portrait.data };
  const known = useKnown(desk, view);
  const blocked = drawer || requests.busy || !view.available || known.saving;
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
    known,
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

function ProfileButtons({ intent }: { intent: Intent }) {
  return (
    <div className="jd-detail-actions">
      <button type="button" className="jd-primary" disabled={!intent.ready} onClick={intent.want}>
        想认识
      </button>

      <button
        type="button"
        className="jd-link"
        disabled={!intent.ready}
        onClick={intent.known.mark}
      >
        {intent.known.saving ? "记录中…" : "已认识"}
      </button>
      {intent.known.error && <p role="alert">{intent.known.error}</p>}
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

export function Candidate({ desk, person }: CandidateProps) {
  const { page, hand, event } = desk;
  const returning =
    page.returning ||
    hand.restored ||
    (!!page.deliveredAt && Date.now() - page.deliveredAt >= 30000);
  const view = useViewer({ event, person, returning }, hand.expire);
  const intent = useIntent(desk, view);
  return (
    <>
      <CardFace
        view={view}
        locked={intent.blocked}
        slide={(side) => (side === "skip" ? intent.skip() : intent.want())}
      />
      {view.available && <Tools desk={desk} intent={intent} view={view} />}
      <FullProfile
        view={view}
        inTeam={!!page.team}
        onAccepted={(id) => {
          view.show(false);
          desk.requests.accept(person.id, view.info.name, id);
        }}
        slot={<ProfileButtons intent={intent} />}
      />
    </>
  );
}
