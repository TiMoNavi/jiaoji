import type { ComponentType } from "react";
import { api } from "@jiaoji/api-client";
import { matchCardText, Uuid } from "@jiaoji/schema";
import { hideContacts } from "./components/flow/store";
export { OpeningMessage, openingTopics } from "./opening-message";

export function contactCardText(value: unknown) {
  const text = matchCardText(value);
  return hideContacts(text) !== text || /［.+已隐藏］/u.test(text) ? "" : text;
}

export type RequestItem = {
  id: string;
  requesterId?: string;
  targetId?: string;
  event_id?: string;
  recommendation_id?: string | null;
  requesterName?: string;
  requesterHandle?: string | null;
  targetName?: string;
  targetHandle?: string | null;
  message: string | null;
  supplemented?: boolean;
  status: string;
  createdAt: string;
  avatar_url: string | null;
};
export type Contact = {
  grant_id: string;
  user_id?: string;
  name: string;
  channels: { kind: string; label: string; value: string }[];
};
export type InboxData = {
  pending_limit?: number;
  incoming: RequestItem[];
  outgoing: RequestItem[];
  contacts: Contact[];
};
export type ContactDecision = "accepted" | "ignored";

export async function readInbox(signal?: AbortSignal, peerId?: string) {
  if (peerId !== undefined && !Uuid.safeParse(peerId).success) throw new Error("请重新选择联系人");
  const timeout = AbortSignal.timeout(15_000);
  const data = await api<InboxData>(
    peerId ? "/contacts/inbox?peer_id=" + peerId : "/contacts/inbox",
    "GET",
    undefined,
    signal ? AbortSignal.any([signal, timeout]) : timeout,
  );
  if (
    !Array.isArray(data?.incoming) ||
    !Array.isArray(data.outgoing) ||
    !Array.isArray(data.contacts)
  )
    throw new Error("收件箱没有加载完整，请刷新后再试");
  if (
    peerId &&
    (data.incoming.some((entry) => entry.requesterId !== peerId) ||
      data.outgoing.some((entry) => entry.targetId !== peerId) ||
      data.contacts.some((entry) => entry.user_id !== peerId))
  )
    throw new Error("联系人有变化，请重新打开");
  return data;
}

export type ContactActions = {
  list: (signal?: AbortSignal) => Promise<InboxData>;
  decide: (id: string, decision: ContactDecision) => Promise<void>;
  Channels: ComponentType<{ contact: Contact }>;
};
