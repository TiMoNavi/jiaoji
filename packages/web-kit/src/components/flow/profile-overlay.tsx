"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ArrowUpRight, X } from "lucide-react";
import type { ProfileData } from "@jiaoji/schema";
import {
  ProfilePaper,
  PublishedPaper,
  usePublishedProfile,
  type EventPaperProps,
} from "../../profile/profile-paper";

type OverlayProps = EventPaperProps & {
  name: string;
  handle?: string | null;
  draft?: ProfileData;
  published?: ProfileData;
  onClose: () => void;
  actions?: ReactNode;
  children?: ReactNode;
};

function ReaderHeader({
  title,
  draft,
  handle,
  close,
}: {
  title: string;
  draft?: ProfileData;
  handle?: string | null;
  close: ReactNode;
}) {
  return (
    <header className="paper-bar">
      <strong>
        {title}
        {draft && " · 草稿"}
      </strong>
      {handle && !draft && (
        <a href={`/p/${encodeURIComponent(handle)}`} target="_blank" rel="noopener noreferrer">
          打开主页 <ArrowUpRight size={16} />
        </a>
      )}
      {close}
    </header>
  );
}

export function ProfileOverlay(props: OverlayProps) {
  const { name, handle, draft, published, onClose, actions, children, ...context } = props;
  const profile = published ?? draft;
  const source = usePublishedProfile(profile ? null : handle, "", true);
  const visible = profile || !handle || source.page.status === "ready";
  const title = visible ? name + "的画像" : "个人主页";
  const close = (
    <button type="button" className="paper-close" aria-label="关闭画像" onClick={onClose}>
      <X size={19} aria-hidden />
      {context.eventId && "关闭"}
    </button>
  );
  return (
    <PaperDialog label={title} onClose={onClose}>
      {!context.eventId && (
        <ReaderHeader title={title} draft={draft} handle={visible ? handle : null} close={close} />
      )}
      <div className="paper-scroll">
        {children}
        {profile ? (
          <ProfilePaper profile={profile} {...context} />
        ) : (
          <PublishedPaper source={source} {...context} />
        )}
      </div>
      {(context.eventId || actions) && (
        <footer className="paper-actions">
          {context.eventId && close}
          {actions}
        </footer>
      )}
    </PaperDialog>
  );
}

type DialogProps = {
  label: string;
  className?: string;
  onClose: () => void;
  children: ReactNode;
};

function useModal() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return dialog;
}

/** 详情、收件箱和介绍请求共用原生模态层，打开时不改变下方工作台的列宽。 */
export function PaperDialog({ label, className = "paper-drawer", onClose, children }: DialogProps) {
  const dialog = useModal();
  return (
    <dialog
      ref={dialog}
      className={className}
      aria-label={label}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        // 忙碌时调用方可以拒绝关闭，避免原生弹窗先消失、错误提示却还留在里面。
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        const node = event.currentTarget;
        if (event.target !== node || !node.classList.contains("paper-drawer")) return;
        const { left, top, right, bottom } = node.getBoundingClientRect();
        if (
          event.clientX < left ||
          event.clientX >= right ||
          event.clientY < top ||
          event.clientY >= bottom
        )
          onClose();
      }}
    >
      {children}
    </dialog>
  );
}
