"use client";

import { useRef, type ReactNode } from "react";
import { PaperDialog } from "./components/flow/profile-overlay";
import { ContactPaper } from "./profile/contact-paper";
import type { useReviewedPeer } from "./contacts";
import { relationChanged } from "./profile/event-reader";

type ProfileProps = {
  peer: ReturnType<typeof useReviewedPeer>;
  onClose: () => void;
  initial?: ReactNode;
  children?: ReactNode;
  extra?: ReactNode;
  onChange?: () => void;
  position?: { top: number };
};

function Pending({ peer, initial, onClose }: ProfileProps) {
  return (
    <>
      <div className="paper-scroll">
        {peer.state.status === "error" ? (
          <div className="paper-state" role="alert">
            暂时无法核对本场画像和好友授权，请重试或返回收件箱查看。
            <button type="button" onClick={peer.retry}>
              重试
            </button>
          </div>
        ) : (
          <div className="paper-state" role="status">
            {peer.state.status === "waiting" && initial}
            正在核对本场画像…
          </div>
        )}
      </div>
      <footer className="paper-actions">
        <button type="button" className="jj-profile-close" onClick={onClose}>
          关闭
        </button>
      </footer>
    </>
  );
}

function Content(props: ProfileProps) {
  const { peer, onClose, children, extra, onChange } = props;
  const { state, eventId, grantId, ref } = peer;
  if (state.status !== "ready") return <Pending {...props} />;
  const { profile } = state;
  const handle = profile.page.owner.handle;
  // 收件人可以凭已送达的来信读主页，不要求已发布自己的画像。
  const surface = grantId && handle ? { handle, eventId } : { peerId: ref.targetId, eventId };
  return (
    <ContactPaper
      profile={profile.page}
      surface={surface}
      peer={ref}
      eventNeeds={profile.card?.needs}
      onClose={onClose}
      onChange={onChange}
      viewer={state.viewer}
      position={props.position}
      onPanel={(panel) => {
        if (state.source && relationChanged(state.relation, panel)) peer.recheck();
      }}
      extra={extra}
    >
      {children}
    </ContactPaper>
  );
}

export function EventProfileDialog(props: ProfileProps) {
  const { state } = props.peer;
  const changed = useRef(false);
  function close() {
    props.onClose();
    if (changed.current) props.onChange?.();
  }
  const title = state.status === "ready" ? state.profile.brief.name + "的完整画像" : "完整画像";
  return (
    <PaperDialog className="paper-drawer jj-event-profile" label={title} onClose={close}>
      <Content
        {...props}
        onClose={close}
        onChange={() => {
          changed.current = true;
        }}
      />
    </PaperDialog>
  );
}
