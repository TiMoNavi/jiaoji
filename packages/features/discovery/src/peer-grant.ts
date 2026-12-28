import { Uuid } from "@jiaoji/schema";
import { peerGrant, readInbox } from "@jiaoji/web-kit/contacts";

export { peerGrant };
export async function readPeerGrant(eventId: string, peerId: string, signal: AbortSignal) {
  if (![eventId, peerId].every((id) => Uuid.safeParse(id).success)) return null;
  return peerGrant(await readInbox(signal, peerId), eventId, peerId);
}
