import {
  ApiFailure,
  changeIntroductionRequest,
  decideIntroductionRequest,
} from "@jiaoji/api-client";
import type { DiscoveryPerson } from "@jiaoji/schema";
import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { detailFor } from "../discover/requests";
import {
  IntroductionCheckFailed,
  recheckBeforeSending,
  prepareMessage,
  submitIntroduction,
  type Source,
  type Attempt,
} from "../person-access";

export function swipeSource(event: string, person: DiscoveryPerson): Source {
  return {
    eventId: event,
    person: {
      id: person.id,
      recommendation_id: person.recommendation_id,
      name: person.display_name,
      tagline: "",
      tags: [],
    },
    load: (_id, _recommendation, signal) => detailFor(event, person, signal),
  };
}

export function emptyRequest(): Attempt {
  return { id: newRequestId(), message: "" };
}

export function sendRequest(
  event: string,
  person: DiscoveryPerson,
  attempt: Attempt,
  signal: AbortSignal,
) {
  if (person.kind === "review") throw new ApiFailure("forbidden", "回顾时不能发起新请求。");
  return submitIntroduction(swipeSource(event, person), attempt, signal);
}

export async function acceptRequest(source: Source, id: string, signal: AbortSignal) {
  await recheckBeforeSending(source, signal);
  signal.throwIfAborted();
  await decideIntroductionRequest(id, "accepted", signal);
}

export async function appendRequest(source: Source, id: string, note: string, signal: AbortSignal) {
  const { message } = prepareMessage(note);
  await recheckBeforeSending(source, signal);
  signal.throwIfAborted();
  await changeIntroductionRequest(id, { action: "append", message }, signal);
}

export function resendLimitReached(error: unknown) {
  return error instanceof ApiFailure && error.code === "resend_limit_reached";
}

export function requestProblem(error: unknown, blank = false) {
  if (resendLimitReached(error))
    return "在这场活动里，给这位成员重发请求的次数已用完。可以看看其他人。";
  if (error instanceof IntroductionCheckFailed)
    return "暂时无法核对这条推荐。请求没有发出，请稍后再试。";
  const code = error instanceof ApiFailure ? error.code : "network";
  if (code === "rate_limited" && !blank) return "操作过于频繁，请稍后再试。";
  if (code === "rate_limited") return "今天这场活动的无留言请求已用完，仍可附一句话再发。";
  if (["forbidden", "unauthorized", "gone", "not_found"].includes(code))
    return "推荐或联系请求已失效，请重新查看本场推荐。";
  if (code === "conflict") return "请求状态已变化，请到收件箱核对。";
  if (code === "validation_failed" || code === "bad_request")
    return "请修改内容再试，先别留下联系方式。";
  return "暂时无法确认结果。请先在收件箱核对，再决定是否重试。";
}
