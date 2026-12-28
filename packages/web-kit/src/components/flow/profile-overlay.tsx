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

export function ProfileOverlay({
  name,
  handle,
  draft,
  published,
  onClose,
  actions,
  children,
}: OverlayProps) {
  const profile = published ?? draft;
  const source = usePublishedProfile(profile ? null : handle, "", true);
  const visible = profile || !handle || source.page.status === "ready";
  const title = visible ? name + "的画像" : "个人主页";
  return (
    <PaperDialog label={title} onClose={onClose}>
      <header className="paper-bar">
        <strong>
          {title}
          {draft && " · 草稿"}
        </strong>
        {visible && handle && !draft && (
          <a href={`/p/${encodeURIComponent(handle)}`} target="_blank" rel="noopener noreferrer">
            打开主页 <ArrowUpRight size={16} />
          </a>
        )}
        <button aria-label="关闭画像" onClick={onClose}>
          <X size={19} />
        </button>
      </header>
      <div className="paper-scroll">
        {children}
        {profile ? <ProfilePaper profile={profile} /> : <PublishedPaper source={source} />}
      </div>
      {actions && <footer className="paper-actions">{actions}</footer>}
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
        if (event.target === event.currentTarget) onClose();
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
