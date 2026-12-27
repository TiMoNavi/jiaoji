import type { Contact, InboxData, RequestItem } from "@jiaoji/web-kit/contacts";
import { validId, type Tab, type ListScope } from "./route";
import type { Decision } from "./refresh";

const backlogLimits = { withMessage: 5, withoutMessage: 20 };
type State = "connected" | "pending" | "sent" | "ignored" | "unavailable";
export type Row = {
  id: string;
  name: string;
  handle?: string | null;
  item?: RequestItem;
  contact?: Contact;
  state: State;
  meeting?: { eventId: string; grantId: string };
};

function requests(
  items: RequestItem[],
  incoming: boolean,
  connections: Map<string, Contact>,
): Row[] {
  return items.flatMap((item) => {
    const { id } = item;
    if (!validId(id) || item.status === "revoked") return [];
    const name = (incoming ? item.requesterName : item.targetName) || "交集成员";
    const handle = incoming ? item.requesterHandle : item.targetHandle;
    const peer = incoming ? item.requesterId : item.targetId;
    const contact = connections.get(id);
    const consistent = contact && validId(peer) && contact.user_id === peer;
    if (item.status === "accepted" && consistent) {
      const meeting = validId(item.event_id) ? { eventId: item.event_id, grantId: id } : undefined;
      return [{ id, name, handle, item, contact, meeting, state: "connected" }];
    }
    const state = requestState(incoming, item.status);
    return [{ id, name, handle, item, state }];
  });
}

function requestState(incoming: boolean, status: string): State {
  if (!incoming) return ["pending", "sent", "ignored"].includes(status) ? "sent" : "unavailable";
  if (status === "pending" || status === "ignored") return status;
  return "unavailable";
}

export function actionable(row: Row, change: Decision) {
  if (row.id !== change.id || row.item?.status !== "pending") return false;
  if ("decision" in change || change.action === "defer") return row.state === "pending";
  return row.state === "sent" && (change.action === "withdraw" || !row.item.message?.trim());
}

// 已交换的联系可独立于介绍保留，不能从联系人倒推活动、正文或推荐来源。
function standalone(items: Contact[], known: Set<string>): Row[] {
  return items.flatMap((contact) => {
    const id = contact.grant_id;
    if (known.has(id) || !validId(id) || !validId(contact.user_id)) return [];
    return [{ id, name: contact.name, contact, state: "connected" }];
  });
}
function duplicates(ids: string[]) {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) repeated.add(id);
    seen.add(id);
  }
  return repeated;
}

function byTab(data: InboxData, scope: ListScope) {
  const ambiguous = duplicates([...data.incoming, ...data.outgoing].map((item) => item.id));
  const repeated = duplicates(data.contacts.map((contact) => contact.grant_id));
  const approved = data.contacts.filter(
    ({ grant_id }) => !repeated.has(grant_id) && !ambiguous.has(grant_id),
  );
  const connections = new Map(approved.map((contact) => [contact.grant_id, contact]));
  const unique = (item: RequestItem) => !ambiguous.has(item.id);
  const received = requests(data.incoming.filter(unique), true, connections);
  const sent = requests(data.outgoing.filter(unique), false, connections);
  const relevant = (row: Row) => !scope.eventId || scope.eventId === row.item?.event_id;
  const incoming = received.filter(relevant);
  const outgoing = sent.filter(relevant);
  const contacts = [...incoming, ...outgoing].filter((row) => row.contact);
  contacts.sort((a, b) => Date.parse(b.item!.createdAt) - Date.parse(a.item!.createdAt));
  if (!scope.eventId) {
    const known = new Set([...data.incoming, ...data.outgoing].map((item) => item.id));
    contacts.push(...standalone(approved, known));
  }
  const backlog = received.filter((row) => row.state === "pending");
  const withMessage = backlog.filter((row) => row.item?.message?.trim()).length;
  return { incoming, outgoing, contacts, pending: backlog.length, withMessage };
}

type Groups = ReturnType<typeof byTab>;
function locate(groups: Groups, scope: ListScope, grantId?: string): Tab {
  const preferred = scope.tab ?? "incoming";
  if (!grantId) return preferred;
  const match = (row: Row) => row.id === grantId;
  if (scope.tab && groups[preferred].some(match)) return preferred;
  if (groups.contacts.some(match)) return "contacts";
  if (groups.outgoing.some(match)) return "outgoing";
  return "incoming";
}
export function resolveInbox(data: InboxData, scope: ListScope, choice?: Tab) {
  const groups = byTab(data, scope);
  const grantId = choice ? undefined : scope.grantId;
  const tab = choice ?? locate(groups, scope, grantId);
  const rows = groups[tab];
  const { pending, withMessage } = groups;
  const withoutMessage = pending - withMessage;
  const paused =
    withMessage >= backlogLimits.withMessage || withoutMessage >= backlogLimits.withoutMessage;
  const pinned = grantId && rows.find((row) => row.id === grantId);
  const stale = !!grantId && !pinned;
  const priority = (row: Row) => (row === pinned ? 2 : Number(row.state === "pending"));
  rows.sort((a, b) => priority(b) - priority(a));
  return {
    tab,
    rows: stale ? [] : rows,
    pending,
    withMessage,
    withoutMessage,
    paused,
    stale,
    pinned: grantId,
  };
}
