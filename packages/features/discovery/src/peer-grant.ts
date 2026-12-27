import { ContactInput, MAX_CONTACTS, Uuid } from "@jiaoji/schema";
import { readInbox, type InboxData } from "@jiaoji/web-kit/contacts";

const approvedChannels = ContactInput.omit({ audience: true }).strict().array().max(MAX_CONTACTS);

/** 独立保留的联系人不能还原已过期的活动关系。只接受本场双向同意且与对方对应的授权。 */
export function peerGrant(inbox: InboxData, eventId: string, peerId: string) {
  const { incoming, outgoing, contacts } = inbox;
  for (const row of contacts) {
    const id = row.grant_id;
    if (row.user_id !== peerId || !Uuid.safeParse(id).success) continue;
    if (contacts.filter((item) => item.grant_id === id).length !== 1) continue;
    const received = incoming.filter((item) => item.id === id);
    const sent = outgoing.filter((item) => item.id === id);
    if (received.length + sent.length !== 1) continue;
    const grant = received[0] ?? sent[0];
    if (grant.status !== "accepted" || grant.event_id !== eventId) continue;
    if ((received.length ? grant.requesterId : grant.targetId) !== peerId) continue;
    const channels = approvedChannels.safeParse(row.channels);
    if (!channels.success) throw new Error("授权内容已变化，请重新核对。");
    return { id, channels: channels.data };
  }
  return null;
}

export async function readPeerGrant(eventId: string, peerId: string, signal: AbortSignal) {
  if (![eventId, peerId].every((id) => Uuid.safeParse(id).success)) return null;
  return peerGrant(await readInbox(signal, peerId), eventId, peerId);
}
