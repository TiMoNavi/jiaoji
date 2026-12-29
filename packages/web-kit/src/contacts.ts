"use client";

import { useEffect, useEffectEvent, useRef, useState, type ComponentType } from "react";
import { reviewVisible } from "./lib/visible-review";
import { api, ApiFailure } from "@jiaoji/api-client";
import { ContactInput, MAX_CONTACTS, matchCardText, PersonDetail, Uuid } from "@jiaoji/schema";
import { hideContacts } from "./components/flow/store";
import type { ContactChannel } from "@jiaoji/blocks";
import { CONTACT_KIND_NAME } from "./lib/me";
export { DEFAULT_PENDING_LIMIT } from "@jiaoji/schema";
export { EventProfileDialog } from "./opening-message.profile";
export { OpeningMessage, openingTopics, FriendChannels, Agreement } from "./opening-message";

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

export type EventPerson = PersonDetail & { page: NonNullable<PersonDetail["page"]> };
export type EventPeer = {
  eventId: string;
  targetId: string;
  recommendationId?: string;
  /** 仅从已核对的个人主页直接发起，不能由缺少推荐号推断。 */
  origin?: "profile";
};

function stale(): never {
  throw new ApiFailure("forbidden", "本场资料或申请已变化，请重新打开。");
}

/** 只交付可见的同场发布版。需要和联系授权各有来源，不从画像内部取用。 */
export function eventPerson(raw: unknown, ref: EventPeer): EventPerson {
  const result = PersonDetail.safeParse(raw);
  if (!result.success) stale();
  const { brief, page } = result.data;
  if (!page || brief.id !== ref.targetId || brief.recommendation_id !== ref.recommendationId)
    stale();
  if (page.meta.view !== "event" || !page.meta.publishedNo || page.meta.draftVersion !== undefined)
    stale();
  if (page.scope !== "global" && page.scope !== "event:" + ref.eventId) stale();
  if (brief.handle && page.owner.handle && brief.handle !== page.owner.handle) stale();
  if (page.facts.some((f) => f.role === "seek" || f.block === "seeking" || f.block === "contact"))
    stale();
  if (page.layout.blocks.some((block) => block.type === "seeking" || block.type === "contact"))
    stale();
  return { ...result.data, page };
}

export async function readEventPerson(ref: EventPeer, signal: AbortSignal, grantId?: string) {
  const { eventId, targetId, recommendationId } = ref;
  const ids = [eventId, targetId, grantId, recommendationId].filter((id) => id !== undefined);
  if (!ids.every((id) => Uuid.safeParse(id).success) || (grantId && recommendationId)) stale();
  const query = new URLSearchParams({ event_id: eventId });
  if (grantId) query.set("grant_id", grantId);
  else if (recommendationId) query.set("recommendation_id", recommendationId);
  const limit = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  const detail = await api("/match/people/" + targetId + "?" + query, "GET", undefined, limit);
  limit.throwIfAborted();
  return eventPerson(detail, ref);
}

const approvedChannels = ContactInput.omit({ audience: true }).strict().array().max(MAX_CONTACTS);
export function validChannels(raw: unknown) {
  const result = approvedChannels.safeParse(raw);
  if (!result.success) throw new Error("好友授权有变化，请重新核对。");
  return result.data;
}

/** 独立保留的联系人不能用来恢复已过期的活动关系。 */
export function peerGrant(inbox: InboxData, eventId: string, peerId: string) {
  const { incoming, outgoing, contacts } = inbox;
  const peers = contacts.filter((row) => row.user_id === peerId);
  if (peers.length !== 1) return null;
  const row = peers[0];
  const id = row.grant_id;
  if (!Uuid.safeParse(id).success || contacts.filter((item) => item.grant_id === id).length !== 1)
    return null;
  const received = incoming.filter((item) => item.id === id);
  const sent = outgoing.filter((item) => item.id === id);
  if (received.length + sent.length !== 1) return null;
  const request = received[0] ?? sent[0];
  if (request.status !== "accepted" || request.event_id !== eventId) return null;
  if ((received.length ? request.requesterId : request.targetId) !== peerId) return null;
  return { id, channels: validChannels(row.channels) };
}

export type Friend = NonNullable<ReturnType<typeof peerGrant>>;
export type Relationship =
  | ({ kind: "friend" } & Friend)
  | { kind: "incoming"; id: string; message: string }
  | { kind: "outgoing"; id: string; supplemented: boolean }
  | { kind: "elsewhere"; id: string; tab: "incoming" | "outgoing" | "contacts" }
  | { kind: "none" };

export function paperChannels(friend: Friend): ContactChannel[] {
  return friend.channels.map(({ kind, value, label }, index) => ({
    id: friend.id + "-" + index,
    kind: kind === "wechat_id" ? "wechat" : kind,
    label: label || CONTACT_KIND_NAME[kind],
    value,
  }));
}

export function relationship(data: InboxData, ref: EventPeer): Relationship {
  const { eventId, targetId } = ref;
  const incoming = data.incoming.filter(
    (row) => row.requesterId === targetId && row.status === "pending",
  );
  const outgoing = data.outgoing.filter(
    (row) => row.targetId === targetId && row.status === "pending",
  );
  const contacts = data.contacts.filter((row) => row.user_id === targetId);
  if (incoming.length + outgoing.length + contacts.length > 1) stale();
  if (contacts.length) {
    const approved = peerGrant(data, eventId, targetId);
    if (approved) return { kind: "friend", ...approved };
    const id = contacts[0].grant_id;
    if (
      !Uuid.safeParse(id).success ||
      [...data.incoming, ...data.outgoing].some((row) => row.id === id && row.event_id === eventId)
    )
      stale();
    return { kind: "elsewhere", tab: "contacts", id };
  }
  const row = incoming[0] ?? outgoing[0];
  if (!row) return { kind: "none" };
  const { id } = row;
  if (
    !Uuid.safeParse(id).success ||
    [...data.incoming, ...data.outgoing].filter((r) => r.id === id).length !== 1
  )
    stale();
  if (row.event_id !== eventId)
    return { kind: "elsewhere", id, tab: incoming.length ? "incoming" : "outgoing" };
  return incoming.length
    ? { kind: "incoming", id, message: row.message?.trim() || "TA 想认识你，旧申请没有附言。" }
    : { kind: "outgoing", id, supplemented: !!row.supplemented };
}

export async function readRelationship(ref: EventPeer, signal: AbortSignal) {
  if (![ref.targetId, ref.eventId].every((id) => Uuid.safeParse(id).success)) stale();
  const inbox = await readInbox(signal, ref.targetId);
  signal.throwIfAborted();
  return relationship(inbox, ref);
}

type PeerReview = {
  ref: EventPeer;
  grantId?: string;
  expected?: { kind: "friend" | "outgoing"; id: string };
  read?: (signal: AbortSignal) => Promise<EventPerson>;
  failed?: (error: unknown) => void;
};
type PeerSnapshot = { profile: EventPerson; relation: Relationship };
type PeerState = { key: string } & (
  { status: "waiting" | "hidden" | "error" } | ({ status: "ready" } & PeerSnapshot)
);

/** 来件接收人用自己的申请授权。通过以后撤销该读取路径，好友要以本场身份重新打开。 */
export async function reviewPeer(options: PeerReview, signal: AbortSignal): Promise<PeerSnapshot> {
  const { ref, grantId, read } = options;
  const limit = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  const [profile, relation] = await Promise.all([
    read ? read(limit) : readEventPerson(ref, limit, grantId),
    readRelationship(ref, limit),
  ]);
  limit.throwIfAborted();
  if (grantId && (relation.kind !== "incoming" || relation.id !== grantId)) stale();
  const expected = options.expected;
  if (expected && (relation.kind !== expected.kind || relation.id !== expected.id)) stale();
  return { profile, relation };
}

function onAccountChange(stop: () => void) {
  const storage = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith("jiaoji-account")) stop();
  };
  window.addEventListener("jiaoji-account", stop);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener("jiaoji-account", stop);
    window.removeEventListener("storage", storage);
  };
}

/** 预检期间离开页面或切走账号，恢复后也不能继续旧操作。已送出的结果只由收件箱重新确认。 */
export async function visibleWrite<T>(
  signal: AbortSignal,
  write: (current: AbortSignal) => Promise<T>,
) {
  const controller = new AbortController();
  const current = AbortSignal.any([signal, controller.signal]);
  const stop = () => controller.abort();
  const hide = () => {
    if (document.hidden) stop();
  };
  const off = onAccountChange(stop);
  document.addEventListener("visibilitychange", hide);
  window.addEventListener("pagehide", stop);
  try {
    hide();
    current.throwIfAborted();
    const result = await write(current);
    current.throwIfAborted();
    return result;
  } finally {
    off();
    document.removeEventListener("visibilitychange", hide);
    window.removeEventListener("pagehide", stop);
  }
}

function useReview(options: PeerReview, key: string, update: (state: PeerState) => void) {
  const check = useEffectEvent((signal: AbortSignal) => reviewPeer(options, signal));
  const failed = useEffectEvent((error: unknown) => options.failed?.(error));
  useEffect(() => {
    const cancel = reviewVisible({
      read: (signal) => check(signal),
      accept(result) {
        update({ key, status: "ready", ...result });
        return true;
      },
      fail(error) {
        update({ key, status: "error" });
        failed(error);
      },
      conceal() {
        update({ key, status: "hidden" });
      },
    });
    const off = onAccountChange(() => {
      cancel();
      update({ key, status: "error" });
      failed(new ApiFailure("unauthorized", "登录账号已变化，重新打开后再试。"));
    });
    return () => {
      cancel();
      off();
    };
  }, [key, update]);
}

/** 纸面和底栏共用一份复核结果。复制时再检查同一个人、授权和渠道，变化即收回。 */
export function useReviewedPeer(options: PeerReview) {
  const { ref, grantId } = options;
  const [attempt, setAttempt] = useState(0);
  const key = [
    ref.eventId,
    ref.targetId,
    ref.recommendationId,
    grantId,
    options.expected?.kind,
    options.expected?.id,
    attempt,
  ].join("/");
  const [snapshot, set] = useState<PeerState>();
  const state: PeerState = snapshot?.key === key ? snapshot : { key, status: "waiting" };
  useReview(options, key, set);
  const copy = useRef<AbortController | null>(null);
  useEffect(() => () => copy.current?.abort(), [snapshot, key]);
  const retry = () => setAttempt((n) => n + 1);
  async function verify() {
    if (document.hidden || state.status !== "ready" || state.relation.kind !== "friend")
      return false;
    copy.current?.abort();
    const controller = (copy.current = new AbortController());
    const checked = await reviewPeer(options, controller.signal).catch(() => undefined);
    if (controller.signal.aborted || document.hidden) return false;
    if (!checked || JSON.stringify(checked.relation) !== JSON.stringify(state.relation)) {
      retry();
      return false;
    }
    return true;
  }
  const friend =
    state.status === "ready" && state.relation.kind === "friend" ? state.relation : undefined;
  const channels = friend ? paperChannels(friend) : undefined;
  return { state, retry, verify, friend, channels, eventId: ref.eventId };
}
