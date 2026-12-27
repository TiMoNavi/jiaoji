import { api, ApiFailure, sendIntroductionRequest } from "@jiaoji/api-client";
import type { InboxData, ContactDecision, Contact, RequestItem } from "@jiaoji/web-kit/contacts";

export type Source = { eventId: string; targetId: string; recommendationId?: string };
export type Target = { name: string; handle?: string };
export type Meeting = { eventId: string; grantId: string };
export const choices = [
  ["not_met", "没聊"],
  ["not_helpful", "聊了没帮助"],
  ["helpful", "聊了有帮助"],
  ["unknown", "暂不回答"],
] as const;
export type Answer = (typeof choices)[number][0];

function timeout(signal?: AbortSignal) {
  const timer = AbortSignal.timeout(15_000);
  return signal ? AbortSignal.any([signal, timer]) : timer;
}

export async function list(signal?: AbortSignal) {
  const data = await api<InboxData>("/contacts/inbox", "GET", undefined, timeout(signal));
  if (
    !Array.isArray(data?.incoming) ||
    !Array.isArray(data.outgoing) ||
    !Array.isArray(data.contacts)
  )
    throw new Error("收件箱没有加载完整，请刷新后再试");
  return data;
}
export async function decide(id: string, decision: ContactDecision, signal?: AbortSignal) {
  await api("/contacts/requests/" + encodeURIComponent(id), "PATCH", { decision }, timeout(signal));
}

export async function meeting(
  { eventId, grantId }: Meeting,
  signal: AbortSignal,
  answer?: Answer,
): Promise<Answer> {
  const path = `/match/events/${encodeURIComponent(eventId)}/meetings/${encodeURIComponent(grantId)}`;
  const saved = await api<{ answer: Answer }>(
    path,
    answer ? "PUT" : "GET",
    answer ? { answer } : undefined,
    timeout(signal),
  );
  if (!choices.some(([value]) => value === saved?.answer) || (answer && saved.answer !== answer))
    throw new Error("还不能确认反馈，请重新读取");
  return saved.answer;
}

type Brief = Target & { id: string; recommendation_id?: string };
export async function loadTarget(source: Source, signal: AbortSignal): Promise<Target> {
  const query = new URLSearchParams({ event_id: source.eventId });
  if (source.recommendationId) query.set("recommendation_id", source.recommendationId);
  const detail = await api<{ brief: Brief }>(
    `/match/people/${encodeURIComponent(source.targetId)}?${query}`,
    "GET",
    undefined,
    timeout(signal),
  );
  const person = detail?.brief;
  if (
    person?.id !== source.targetId ||
    !person.name?.trim() ||
    source.recommendationId !== person.recommendation_id
  )
    throw new Error("原来的介绍对象或推荐已更新，请从活动重新打开");
  return { name: person.name, handle: person.handle };
}

export type Receipt = { href: string; label: string };
function destination(id: string, tab: "outgoing" | "incoming" | "contacts"): Receipt {
  const labels = {
    outgoing: "已发送，查看发出的申请",
    incoming: "对方也想认识你，去处理",
    contacts: "已连接，查看联系方式",
  };
  return { href: "/inbox?tab=" + tab + "&grant_id=" + encodeURIComponent(id), label: labels[tab] };
}

function prior(data: InboxData, targetId: string) {
  const connected = data.contacts.find(
    (contact: Contact & { user_id?: string }) => contact.user_id === targetId,
  );
  if (connected) return destination(connected.grant_id, "contacts");
  const incoming = data.incoming.find(
    (row: RequestItem & { requesterId?: string }) =>
      row.requesterId === targetId && row.status === "pending",
  );
  if (incoming) return destination(incoming.id, "incoming");
  const outgoing = data.outgoing.find(
    (row: RequestItem & { targetId?: string }) =>
      row.targetId === targetId && row.status === "pending",
  );
  if (outgoing) return destination(outgoing.id, "outgoing");
}

export async function deliver(
  source: Source,
  text: string,
  requestId: string,
  signal: AbortSignal,
): Promise<Receipt> {
  const message = text.trim();
  if (!message || message.length > 500) throw new Error("请写 1 到 500 字介绍");
  try {
    const sent = await sendIntroductionRequest(
      source.targetId,
      message,
      {
        event_id: source.eventId,
        recommendation_id: source.recommendationId,
        request_id: requestId,
      },
      timeout(signal),
    );
    return destination(sent.id, sent.status === "accepted" ? "contacts" : "outgoing");
  } catch (error) {
    if (
      signal.aborted ||
      !(error instanceof ApiFailure) ||
      !["conflict", "network"].includes(error.code)
    )
      throw error;
    // 反向申请或回执丢失时，只核对现状，不代替任何一方同意或自动重发。
    const receipt = prior(await list(signal), source.targetId);
    if (receipt) return receipt;
    throw error;
  }
}
