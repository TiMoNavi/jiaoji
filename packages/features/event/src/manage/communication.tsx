import type { PeopleVisibility, OwnedEvent } from "@jiaoji/schema";
import { Poster } from "../poster";
import { PosterDialog } from "../poster-dialog";
import { InvitationPreview } from "../create-event/invitation-preview";
import { invitation } from "../create-event/success";
import type { Workspace } from "../manage";
import { Sheet } from "./ui";
import { useState } from "react";

import { CopyButton } from "@jiaoji/web-kit/event/copy-button";
import type { EventEditorProps } from "./settings";
import { useCommand } from "./resources";

type InvitationProps = EventEditorProps & { code: string; ended?: boolean };
function useInvitation({ event, onChange }: InvitationProps) {
  const [confirming, setConfirming] = useState(false);
  const { run, issue: error, busy } = useCommand();
  function reset() {
    void run<OwnedEvent>("/events/" + event.id + "/code", "POST", undefined, (saved) => {
      onChange(saved);
      setConfirming(false);
    });
  }
  return { confirming, setConfirming, error, reset, busy };
}

function ResetInvitation({
  confirming,
  setConfirming,
  reset,
  busy,
}: ReturnType<typeof useInvitation>) {
  return (
    <>
      {confirming ? (
        <p className="ap-hint">
          换码后，旧链接和已经发出去的海报都会失效。
          <button type="button" className="ap-link" onClick={reset} disabled={busy}>
            {busy ? "正在换码…" : "确认换码"}
          </button>
          <button
            type="button"
            className="ap-link"
            disabled={busy}
            onClick={() => setConfirming(false)}
          >
            取消
          </button>
        </p>
      ) : (
        <button
          type="button"
          className="ap-link ap-share-reset"
          onClick={() => setConfirming(true)}
        >
          换一个邀请码
        </button>
      )}
    </>
  );
}

export function SharePanel(props: InvitationProps) {
  const { code } = props;
  const controls = useInvitation(props);
  const { error } = controls;
  // 这个组件只在浏览器拿到数据后渲染，可以直接用当前来源
  const url = `${window.location.origin}/e/${code}`;
  return (
    <section id="event-invite" className="ap-card ap-share">
      <div className="ap-share-code">
        <span>{code}</span>
        <CopyButton value={code} label="复制邀请码" />
      </div>
      <div className="ap-share-link">
        <span title={url}>{url}</span>
        <CopyButton value={url} label="复制链接" />
      </div>
      {props.ended ? (
        <p className="ap-hint">活动已结束，链接只用于查看活动信息。</p>
      ) : (
        <ResetInvitation {...controls} />
      )}
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
      {!props.ended && <InviteCopy event={props.event} url={url} />}
    </section>
  );
}
function InviteCopy({ event, url }: { event: OwnedEvent; url: string }) {
  const value = invitation(event, url);
  return (
    <div className="org-stack">
      <b>发到微信群</b>
      <p className="org-note" style={{ whiteSpace: "pre-wrap" }}>
        {value}
      </p>
      <CopyButton key={value} value={value} label="复制这段话" />
    </div>
  );
}

const VISIBILITY: { value: PeopleVisibility; title: string; text: string }[] = [
  { value: "organizer", title: "只有我", text: "活动主页只显示人数" },
  { value: "members", title: "本场成员", text: "入场后能在主页看到都有谁" },
  { value: "public", title: "所有人", text: "拿到链接就能看到名单" },
];

function useVisibility({ event, onChange, route }: Workspace) {
  const [selected, setSelected] = useState<PeopleVisibility>();
  const { run, busy, issue } = useCommand();
  function choose(value: PeopleVisibility) {
    if (value === event.people_visibility || busy) return;
    setSelected(value);
    void run<OwnedEvent>("/events/" + event.id, "PATCH", { people_visibility: value }, (saved) => {
      onChange(saved);
      route.close();
    });
  }
  return { saving: busy ? selected : null, error: issue, choose, busy };
}
/** 参加者名单给谁看。只能由主办方在这里点，AI 工具改不了 */
export function Visibility(props: Workspace) {
  const { event } = props;
  const { saving, error, choose, busy } = useVisibility(props);
  return (
    <Sheet title="名单权限" busy={busy} close={() => props.route.close()}>
      <section id="event-visibility" className="ap-card ap-visibility">
        <h2>参加者名单给谁看</h2>
        <div role="radiogroup" aria-label="参加者名单给谁看">
          {VISIBILITY.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={event.people_visibility === option.value}
              disabled={saving !== null}
              onClick={() => choose(option.value)}
            >
              <b>{option.title}</b>
              <span>{saving === option.value ? "正在保存…" : option.text}</span>
            </button>
          ))}
        </div>
        <p className="ap-hint">名单里只有昵称，没有联系方式。</p>
        {error && (
          <p role="alert" className="ev-error">
            {error}
          </p>
        )}
      </section>
    </Sheet>
  );
}

function InvitationArt({ event, stage }: Pick<Workspace, "event" | "stage">) {
  const code = event.code;
  const poster = {
    eventId: event.id,
    posterId: event.settings.poster_id,
    info: event.info,
    code,
    url: code ? window.location.origin + "/e/" + code : null,
  };
  return (
    <aside className="ap-card org-poster">
      <div className="org-print">
        <Poster id="organizer" {...poster} />
      </div>
      <div className="org-stack">
        <b>{code ? "邀请海报" : "海报预览"}</b>
        {code ? (
          <>
            <PosterDialog
              key={JSON.stringify([code, poster.posterId, poster.info])}
              title={event.info.title}
              label="海报与二维码"
              className="ev-ghost"
            >
              <Poster id="share" {...poster} />
            </PosterDialog>
            <InvitationPreview event={event} className="ap-link" />
          </>
        ) : (
          <small>创建者发布后，海报会带上本场邀请码和二维码。</small>
        )}
        {stage === "已结束" && <small>活动已结束，原邀请不再接受新报名。</small>}
      </div>
    </aside>
  );
}

type InvitationState = Pick<
  Workspace,
  "event" | "stage" | "route" | "ended" | "pending" | "onChange"
>;

export function Invitation(state: InvitationState) {
  const { event, ended, route } = state;
  return (
    <Sheet
      title={event.code ? (ended ? "原邀请信息" : "发邀请") : "海报预览"}
      close={() => route.close()}
    >
      <InvitationArt {...state} />
      {event.code && <SharePanel key={event.code} {...state} code={event.code} ended={ended} />}
      {!ended && !state.pending && (
        <a className="ap-link" href="#event-poster">
          修改海报背景
        </a>
      )}
    </Sheet>
  );
}
