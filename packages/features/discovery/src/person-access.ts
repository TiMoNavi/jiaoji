import { eventPerson, type EventPeer } from "@jiaoji/web-kit/contacts";
import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { ApiFailure, sendIntroductionRequest } from "@jiaoji/api-client";
import { Uuid, type PersonBrief, type PersonDetail } from "@jiaoji/schema";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";

export type Source = {
  eventId?: string;
  person: PersonBrief;
  load: (id: string, recommendationId?: string, signal?: AbortSignal) => Promise<PersonDetail>;
};
export type Authorized = PersonDetail & { page: NonNullable<PersonDetail["page"]> };
export type Attempt = { id: string; message: string };
export type Receipt = Awaited<ReturnType<typeof submitIntroduction>>;

function expired(): never {
  throw new ApiFailure("forbidden", "这条推荐已变化，请回到本场重新查看。");
}

export function canIntroduce({ eventId, person }: Source) {
  return [eventId, person.id, person.recommendation_id].every(
    (value) => Uuid.safeParse(value).success,
  );
}

export function asPeer({ eventId, person }: Source): EventPeer {
  return {
    eventId: eventId ?? "",
    targetId: person.id,
    recommendationId: person.recommendation_id,
  };
}

/** 只展示本次请求返回的同场主页。简卡里的节选不能拿来替代整页。 */
type DetailRequest = Omit<Source, "person"> & {
  person: Pick<PersonBrief, "id" | "recommendation_id">;
};
export async function loadAuthorized(
  { eventId, person, load }: DetailRequest,
  signal?: AbortSignal,
): Promise<Authorized> {
  if (!Uuid.safeParse(eventId).success || !Uuid.safeParse(person.id).success) expired();
  const key = person.recommendation_id;
  if (key !== undefined && !Uuid.safeParse(key).success) expired();
  signal?.throwIfAborted();
  const detail = await load(person.id, key, signal);
  signal?.throwIfAborted();
  return eventPerson(detail, { eventId: eventId!, targetId: person.id, recommendationId: key });
}

export function prepareMessage(text: string, previous?: Attempt): Attempt {
  const message = text.trim();
  if (!message || message.length > 500 || hideContacts(message) !== message) {
    throw new ApiFailure("validation_failed", "请写下想聊的事，先别留下联系方式。");
  }
  return previous?.message === message ? previous : { id: newRequestId(), message };
}

export class IntroductionCheckFailed extends Error {
  constructor(cause: unknown) {
    super("暂时无法核对这条推荐。\n本次申请没有发出，理由已保留。", { cause });
  }
}

// 核对和送出是两次请求。只有核对阶段可以确定本次申请还没有发出。
export async function recheckBeforeSending(source: Source, signal: AbortSignal) {
  try {
    await loadAuthorized(source, signal);
    signal.throwIfAborted();
  } catch (error) {
    const temporary = ["network", "unavailable", "upstream_failed", "rate_limited", "internal"];
    if (signal.aborted || (error instanceof ApiFailure && temporary.includes(error.code)))
      throw new IntroductionCheckFailed(error);
    expired();
  }
}

export async function submitIntroduction(source: Source, attempt: Attempt, signal: AbortSignal) {
  const { eventId, person } = source;
  if (!eventId || !canIntroduce(source)) expired();
  signal.throwIfAborted();
  const { message } = prepareMessage(attempt.message, attempt);
  await recheckBeforeSending(source, signal);
  signal.throwIfAborted();
  const result = await sendIntroductionRequest(
    person.id,
    message,
    {
      request_id: attempt.id,
      event_id: eventId,
      recommendation_id: person.recommendation_id,
    },
    signal,
  );
  return describeReceipt(result);
}

type Delivery = Awaited<ReturnType<typeof sendIntroductionRequest>>;
function describeReceipt(result: Delivery) {
  if (result.status === "incoming") {
    return {
      ...result,
      text: "TA 想认识你。",
      href: "/inbox?tab=incoming&grant_id=" + result.id,
    };
  }
  const accepted = result.status === "accepted";
  const text = accepted
    ? "你们已是好友。"
    : result.already_sent
      ? "你已发过申请，无需重复提交。"
      : "申请已发送，TA 同意后会通知你。";
  const tab = accepted ? "contacts" : "outgoing";
  return { ...result, text, href: `/inbox?tab=${tab}&grant_id=${result.id}` };
}
