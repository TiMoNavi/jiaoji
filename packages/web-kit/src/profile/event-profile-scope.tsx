"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { onAccountChange, useReviewedPeer, type EventPerson, type PeerReview } from "../contacts";
import { EventProfileDialog } from "../opening-message.profile";
import { eventReader } from "./event-reader";

type Entry = {
  source: PeerReview;
  initial?: ReactNode;
  extra?: (close: () => void) => ReactNode;
  details?: (detail: EventPerson) => ReactNode;
  onChange?: () => void;
  revoked?: (error: unknown) => boolean;
};
type Reader = {
  open: (entry: Entry) => void;
  showing: boolean;
  expired?: PeerReview["ref"];
};
type Selection = {
  id: number;
  batch?: object;
  reader: ReturnType<typeof eventReader>;
  entry: Entry;
};
type Expired = { batch?: object; expired: PeerReview["ref"] };
type Scope = {
  batch?: object | "loading" | "unavailable";
  viewer?: string;
  children: ReactNode;
};

const ActiveProfile = createContext<Reader | null>(null);

export function useEventProfile() {
  const reader = useContext(ActiveProfile);
  if (!reader) throw new Error("请从活动或收件箱重新打开画像。");
  return reader;
}

function OpenProfile({ selection, close }: { selection: Selection; close: () => void }) {
  const { reader, entry } = selection;
  const peer = useReviewedPeer(reader);
  const { state } = peer;
  const original = peer.ref.recommendationId === entry.source.ref.recommendationId;
  return (
    <EventProfileDialog
      peer={peer}
      onClose={close}
      initial={!reader.verified() && entry.initial}
      onChange={entry.onChange}
      position={reader.position}
      extra={original && entry.extra?.(close)}
    >
      {state.status === "ready" && entry.details?.(state.profile)}
    </EventProfileDialog>
  );
}

/** 原卡片或来信可以先离开列表。当前画像由自己的核对结果决定是否继续展示。 */
function ProfileHost({ batch, viewer, children }: Scope) {
  const [selection, select] = useState<Selection | Expired>();
  const serial = useRef(0);
  useEffect(() => onAccountChange(() => select(undefined)), []);
  const active = selection?.batch === batch ? selection : undefined;
  const resume = active && "reader" in active ? active : undefined;
  const expired = active && "expired" in active ? active.expired : undefined;
  const close = () => select((current) => (current === selection ? undefined : current));
  useEffect(() => {
    if (batch !== "loading" && selection && !resume) close();
  }, [batch, selection, resume]);
  function open(entry: Entry) {
    if (document.hidden || typeof batch === "string") return;
    const id = ++serial.current;
    const reader = eventReader(entry.source, viewer);
    reader.failed = (error) => {
      if (!entry.revoked?.(error)) return entry.source.failed?.(error);
      // 卡片回到前台后可能已重新挂载，只把失效的定位交还给同批次当前卡片。
      select((current) => (current === opened ? { batch, expired: entry.source.ref } : current));
    };
    const opened = { id, batch, entry, reader };
    select(opened);
  }
  return (
    <ActiveProfile.Provider value={{ open, showing: !!resume, expired }}>
      {children}
      {resume && <OpenProfile key={resume.id} selection={resume} close={close} />}
    </ActiveProfile.Provider>
  );
}

// 发现页里的收件箱用外层阅读器，避免关闭抽屉或恢复同一批推荐时丢失正在核对的画像。
export function EventProfileScope(props: Scope) {
  const parent = useContext(ActiveProfile);
  return parent ? props.children : <ProfileHost {...props} />;
}
