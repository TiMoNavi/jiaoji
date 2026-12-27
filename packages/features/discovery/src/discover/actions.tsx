import { useCallback, useEffect, useState } from "react";
import { MailOpen, MessageCirclePlus, Undo2, X } from "lucide-react";
import type { DiscoveryPerson } from "@jiaoji/schema";
import { CloudAsk } from "./cloud";
import type { Desk } from "./deck";
import { CardFace, FullProfile, useViewer, type Viewer } from "./people";
import { useInvitation } from "./invitation";
import { reactTo } from "./requests";
import { revoked } from "./portrait";
import { errorText } from "@jiaoji/api-client";

function useKnown({ hand, event, requests }: Desk, view: Viewer) {
  const [saving, wait] = useState(false);
  const [error, notice] = useState("");
  async function mark() {
    if (saving) return;
    wait(true);
    notice("");
    try {
      await reactTo(event, view.person, "known");
      requests.flush();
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
  const incoming = mail.items?.incoming.get(person.id);
  const known = useKnown(desk, view);
  const blocked = drawer || requests.busy || !view.available || known.saving;
  const ready = !!mail.items && !blocked;
  const send = (note: boolean) => {
    if (!ready) return;
    view.show(false);
    hand.dismiss();
    if (note) requests.compose(person, incoming);
    else requests.want(person, incoming);
  };
  return {
    event,
    person,
    known,
    incoming,
    blocked,
    ready,
    skip,
    want: () => send(false),
    note: () => send(true),
  };
}
type Intent = ReturnType<typeof useIntent>;

export function Undo({ desk }: { desk: Desk }) {
  const { requests, hand, previous } = desk;
  const enabled = !!requests.pending || hand.state.last?.action === "skip";
  return (
    <button
      type="button"
      className="jd-circle"
      aria-label="撤回上一张"
      title="撤回上一张"
      disabled={!enabled || requests.busy}
      onClick={previous}
    >
      <Undo2 size={21} />
    </button>
  );
}

function Buttons({ desk, intent }: { desk: Desk; intent: Intent }) {
  const note = intent.incoming ? "查看 TA 的请求" : "附一句话";
  const Icon = intent.incoming ? MailOpen : MessageCirclePlus;
  return (
    <div className="jd-act">
      <Undo desk={desk} />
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
        想认识
      </button>
      <button
        type="button"
        className="jd-circle"
        aria-label={note}
        title={note}
        disabled={!intent.ready}
        onClick={intent.note}
      >
        <Icon size={21} />
      </button>
    </div>
  );
}

function ProfileButtons({ intent }: { intent: Intent }) {
  return (
    <div className="jd-detail-actions">
      <button type="button" className="jd-primary" disabled={!intent.ready} onClick={intent.want}>
        {intent.incoming ? "TA 想认识你，查看请求" : "想认识，告诉 TA"}
      </button>
      {!intent.incoming && (
        <button type="button" className="jd-link" disabled={!intent.ready} onClick={intent.note}>
          附一句话
        </button>
      )}
      {!intent.incoming && (
        <button
          type="button"
          className="jd-link"
          disabled={!intent.ready}
          onClick={intent.known.mark}
        >
          {intent.known.saving ? "记录中…" : "已认识"}
        </button>
      )}
      {intent.known.error && <p role="alert">{intent.known.error}</p>}
    </div>
  );
}

function Instructions() {
  return (
    <div className="jd-instructions">
      <strong>左右滑，看看今天有谁</strong>
      <p>左滑跳过，对方不会知道。右滑想认识，可以在 4 秒内撤回。滑下一张会立即发出。</p>
      <p>
        <kbd>←</kbd>
        <kbd>→</kbd> 也可以用方向键
      </p>
    </div>
  );
}
function RequestStatus({ mail }: { mail: Desk["mail"] }) {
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
      <p className="jd-policy">
        {desk.requests.pending
          ? "4 秒内可撤回，离开页面会取消。滑下一张会立即发出。"
          : "右滑会告诉对方。双方同意后，互相看到愿意给的联系方式。"}
      </p>
      <RequestStatus mail={mail} />
      {talk && !view.open && !desk.drawer && (
        <div className="jd-cloud-slot">
          <CloudAsk
            event={intent.event}
            person={intent.person}
            onPlanet={desk.planet}
            onWant={intent.want}
            onNote={intent.note}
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

export function Candidate(props: CandidateProps) {
  const { busy } = props.desk.requests;
  const [recheck, requireCheck] = useState(false);
  useEffect(() => {
    if (busy) requireCheck(true);
  }, [busy]);
  // 弹窗和卡片不能各自保留一份过期资料。关窗后先重新核对，再恢复刷卡。
  return busy ? null : <ActiveCandidate {...props} recheck={recheck} />;
}

function ActiveCandidate({ desk, person, recheck }: CandidateProps & { recheck: boolean }) {
  const { page, hand, event } = desk;
  const returning =
    recheck ||
    page.returning ||
    hand.restored ||
    (!!page.deliveredAt && Date.now() - page.deliveredAt >= 30000);
  const view = useViewer({ event, person, returning }, hand.expire);
  const intent = useIntent(desk, view);
  return (
    <>
      <CardFace
        view={view}
        incoming={intent.incoming}
        locked={intent.blocked}
        slide={(side) => (side === "skip" ? intent.skip() : intent.want())}
      />
      {view.available && <Tools desk={desk} intent={intent} view={view} />}
      <FullProfile view={view} inTeam={!!page.team} slot={<ProfileButtons intent={intent} />} />
    </>
  );
}
