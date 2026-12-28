"use client";

import type { ReactNode } from "react";
import { PaperDialog } from "./components/flow/profile-overlay";
import { ProfilePaper } from "./profile/profile-paper";
import type { useReviewedPeer } from "./contacts";
import { FriendChannels } from "./opening-message";

type ProfileProps = {
  peer: ReturnType<typeof useReviewedPeer>;
  onClose: () => void;
  initial?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
};

function Content({ peer, initial, children }: ProfileProps) {
  const { state, retry, eventId, channels } = peer;
  if (state.status === "error")
    return (
      <div className="paper-state" role="alert">
        暂时无法核对本场画像和好友授权，请重试或返回收件箱查看。
        <button type="button" onClick={retry}>
          重试
        </button>
      </div>
    );
  if (state.status !== "ready")
    return (
      <div className="paper-state" role="status">
        {state.status === "waiting" && initial}
        正在核对本场画像…
      </div>
    );
  const { profile } = state;
  return (
    <>
      <ProfilePaper
        profile={profile.page}
        eventId={eventId}
        eventNeeds={profile.card?.needs}
        channels={channels}
      />
      {children}
    </>
  );
}

export function EventProfileDialog(props: ProfileProps) {
  const { peer, onClose, actions } = props;
  const { state, friend, verify } = peer;
  const relation = state.status === "ready" ? state.relation : undefined;
  const title = state.status === "ready" ? state.profile.brief.name + "的完整画像" : "完整画像";
  return (
    <PaperDialog className="paper-drawer jj-event-profile" label={title} onClose={onClose}>
      <div className="paper-scroll">
        <Content {...props} />
      </div>
      <footer className="paper-actions">
        {relation?.kind === "incoming" && (
          <p className="jj-received-note">
            <strong>TA 想认识你</strong>
            {relation.message}
          </p>
        )}
        {friend && <FriendChannels friend={friend} verify={verify} />}
        <div className="jj-profile-buttons">
          <button type="button" className="jj-profile-close" onClick={onClose}>
            关闭
          </button>
          {relation && !friend && actions}
        </div>
      </footer>
    </PaperDialog>
  );
}
