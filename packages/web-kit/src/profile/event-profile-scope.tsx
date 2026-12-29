"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { onAccountChange, useReviewedPeer, type EventPerson, type PeerReview } from "../contacts";
import { EventProfileDialog } from "../opening-message.profile";
import { eventReader } from "./event-reader";

type Entry = {
  source: PeerReview;
  initial?: ReactNode;
  extra?: (close: () => void) => ReactNode;
  details?: (detail: EventPerson) => ReactNode;
  onChange?: () => void;
};
type Reader = {
  open: (entry: Entry) => void;
  showing: boolean;
};
type Selection = {
  batch?: object;
  reader: ReturnType<typeof eventReader>;
  entry: Entry;
};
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
  const [selection, select] = useState<Selection>();
  const close = () => select(undefined);
  useEffect(() => onAccountChange(close), []);
  const resume = selection && selection.batch === batch;
  useEffect(() => {
    if (batch !== "loading" && selection && !resume) select(undefined);
  }, [batch, selection, resume]);
  function open(entry: Entry) {
    if (document.hidden || typeof batch === "string") return;
    select({ batch, entry, reader: eventReader(entry.source, viewer) });
  }
  return (
    <ActiveProfile.Provider value={{ open, showing: !!resume }}>
      {children}
      {resume && <OpenProfile selection={selection} close={close} />}
    </ActiveProfile.Provider>
  );
}

// 发现页里的收件箱用外层阅读器，避免关闭抽屉或恢复同一批推荐时丢失正在核对的画像。
export function EventProfileScope(props: Scope) {
  const parent = useContext(ActiveProfile);
  return parent ? props.children : <ProfileHost {...props} />;
}
