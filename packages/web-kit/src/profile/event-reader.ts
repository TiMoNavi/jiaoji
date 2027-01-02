import { api, ApiFailure } from "@jiaoji/api-client";
import { Uuid, type ProfileContactSection } from "@jiaoji/schema";
import { matchesPageAccount } from "../lib/session";
import { readRelationship, reviewPeer, type PeerReview, type Relationship } from "../contacts";
import { changedContacts } from "./contact-access";

type Link = { kind: Relationship["kind"]; id?: string };
function link(relation: Relationship): Link {
  return { kind: relation.kind, id: "id" in relation ? relation.id : undefined };
}

function same(left: Link, right: Link) {
  return left.kind === right.kind && left.id === right.id;
}

export function relationChanged(before: Relationship, panel: ProfileContactSection) {
  if (before.kind === "elsewhere") return false;
  const kind = panel.state === "available" || panel.state === "different" ? "none" : panel.state;
  return before.kind !== kind || link(before).id !== panel.grant_id;
}

async function verifyAccount(signal: AbortSignal, viewer?: string) {
  const account = await api<{ id: string }>("/account/me", "GET", undefined, signal);
  signal.throwIfAborted();
  const id = Uuid.safeParse(account?.id).data;
  if (!id || (viewer && viewer !== id) || !matchesPageAccount(id))
    throw new ApiFailure("unauthorized", "登录账号已变化，请重新打开画像。");
  return id;
}

// 只有已打开并通过原来源核对的画像才能随关系变化继续阅读。不能把失效链接当作普通主页重试。
function nextSource(previous: PeerReview, prior: Link, current: Link): PeerReview {
  if (same(prior, current)) return previous;
  if (current.kind === "elsewhere" || prior.kind === "elsewhere") throw changedContacts();
  if (prior.id && current.id && prior.id !== current.id) throw changedContacts();
  const { eventId, targetId } = previous.ref;
  const ref = { eventId, targetId };
  if (current.kind === "friend" && current.id)
    return { ref, expected: { kind: "friend", id: current.id } };
  if (current.kind === "incoming" && current.id) return { ref, grantId: current.id };
  if (current.kind === "outgoing" && current.id)
    return { ref, expected: { kind: "outgoing", id: current.id } };
  if (current.kind === "none" && prior.id) return { ref };
  throw changedContacts();
}

type Verified = { viewer: string; source: PeerReview; relation: Link };

async function direction(verified: Verified, signal: AbortSignal) {
  const latest = link(await readRelationship(verified.source.ref, signal));
  const source = nextSource(verified.source, verified.relation, latest);
  return { source, expected: latest };
}

/** 换回前台只保存同场定位和上一次已核对的关系编号，不保留已交付的原话或渠道。 */
export function eventReader(initial: PeerReview, reader?: string) {
  let verified: Verified | undefined;
  async function follow(active: AbortSignal) {
    const signal = AbortSignal.any([active, AbortSignal.timeout(15_000)]);
    const viewer = await verifyAccount(signal, verified?.viewer ?? reader);
    const { source, expected } = verified
      ? await direction(verified, signal)
      : { source: initial, expected: undefined };
    signal.throwIfAborted();
    const detail = await reviewPeer(source, signal);
    const relation = link(detail.relation);
    if (expected && !same(expected, relation)) throw changedContacts();
    await verifyAccount(signal, viewer);
    signal.throwIfAborted();
    verified = { viewer, source, relation };
    return { ...detail, source: { ref: source.ref, grantId: source.grantId }, viewer };
  }
  return { ...initial, follow, position: { top: 0 }, verified: () => !!verified };
}
