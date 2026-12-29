import {
  changeIntroductionRequest,
  decideIntroductionRequest,
  disconnectFriend,
  sendIntroductionRequest,
} from "@jiaoji/api-client";
import type { ContactSectionItem, ProfileContactSection } from "@jiaoji/schema";
import { hideContacts } from "../components/flow/store";
import { readEventPerson, readInbox } from "../contacts";
import { copyChannel } from "../opening-message.copy";
import { applicationPeer, changedContacts, confirmPanel, type ContactPage } from "./contact-access";
import type { LivePanel } from "./contact-watch";

export type ContactOperation =
  | { action: "open" | "disconnect" | "withdraw" | "accepted" | "ignored" }
  | { action: "send"; message: string; requestId: string }
  | { action: "append"; message: string };

export async function originalReason({ panel, signal }: LivePanel) {
  if (!panel.grant_id || !panel.peer_id) throw changedContacts();
  const inbox = await readInbox(signal, panel.peer_id);
  signal.throwIfAborted();
  const received = panel.state === "incoming";
  const rows = received ? inbox.incoming : inbox.outgoing;
  const matching = rows.filter(
    (row) => row.id === panel.grant_id && row.event_id === panel.event_id,
  );
  const row = matching[0];
  if (matching.length !== 1 || !row) throw changedContacts();
  // 旧版来信面板未带补句标志，原话只认刚核对过的收件箱。
  if (
    (!received || panel.supplemented !== undefined) &&
    !!row.supplemented !== !!panel.supplemented
  )
    throw changedContacts();
  if (
    received
      ? row.status !== "pending" || row.targetId !== panel.viewer_id
      : !["sent", "pending", "ignored"].includes(row.status)
  )
    throw changedContacts();
  return row.message?.trim() || "这份申请没有附言。";
}

async function confirmSource(page: ContactPage, panel: ProfileContactSection, signal: AbortSignal) {
  const peer = applicationPeer(page, panel);
  if (peer.recommendationId) {
    const latest = await readEventPerson(peer, signal);
    if (latest.page.meta.publishedNo !== page.version) throw changedContacts();
  }
  return peer;
}

function validNote(message: string) {
  const text = message.trim();
  if (!text || text.length > 500 || hideContacts(text) !== text || /［.+?已隐藏］/u.test(text))
    throw new Error("请写 1 到 500 字理由，先别留下联系方式。");
  return text;
}

async function apply(
  page: ContactPage,
  panel: ProfileContactSection,
  operation: Extract<ContactOperation, { action: "send" }>,
  signal: AbortSignal,
) {
  const peer = await confirmSource(page, panel, signal);
  signal.throwIfAborted();
  const receipt = await sendIntroductionRequest(
    peer.targetId,
    validNote(operation.message),
    {
      request_id: operation.requestId,
      event_id: peer.eventId,
      recommendation_id: peer.recommendationId,
    },
    signal,
  );
  if (receipt.status === "incoming") return "TA 也发来了申请，请先看看原话。";
  if (receipt.status === "accepted") return "你们已是好友。";
  return "已申请，等 TA 同意。";
}

export async function performContact(
  page: ContactPage,
  current: LivePanel,
  operation: ContactOperation,
) {
  const signal = AbortSignal.any([current.signal, AbortSignal.timeout(15_000)]);
  const panel = await confirmPanel(page, current.panel, signal);
  const { state, grant_id: id } = panel;
  signal.throwIfAborted();
  if (operation.action === "open") {
    await confirmSource(page, panel, signal);
    return "";
  }
  if (operation.action === "send") return apply(page, panel, operation, signal);
  if (!id) throw changedContacts();
  if (operation.action === "disconnect" && state === "friend") {
    await disconnectFriend(id, signal);
    return "已解除好友。";
  }
  if (operation.action === "withdraw" && state === "outgoing") {
    await changeIntroductionRequest(id, { action: "withdraw" }, signal);
    return "已撤回申请。";
  }
  if (operation.action === "append" && state === "outgoing" && !panel.supplemented) {
    await changeIntroductionRequest(
      id,
      { action: "append", message: validNote(operation.message) },
      signal,
    );
    return "已补上留言。";
  }
  if ((operation.action === "accepted" || operation.action === "ignored") && state === "incoming") {
    await decideIntroductionRequest(id, operation.action, signal);
    return operation.action === "accepted" ? "你们已是好友。" : "已跳过，对方不会收到通知。";
  }
  throw changedContacts();
}

export function copyItem(page: ContactPage, current: LivePanel, item: ContactSectionItem) {
  if (!("value" in item)) throw changedContacts();
  const { signal, panel } = current;
  const active = () => !signal.aborted && !document.hidden;
  return copyChannel(
    item.value,
    async () => {
      const checked = await confirmPanel(page, panel, signal);
      const fresh = checked.items[panel.items.indexOf(item)];
      return JSON.stringify(fresh) === JSON.stringify(item);
    },
    active,
  );
}
