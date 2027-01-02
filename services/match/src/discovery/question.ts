import { isDeepStrictEqual } from "node:util";
import { AppError } from "@jiaoji/server";
import { authorized, safeText } from "../evidence/authorization";
import { measured } from "../measured";
import { answerQuestion } from "../service/questions";
import { matchContext, type MatchContext } from "../types";
import { allowedCard } from "../verify";
import { confirmDelivery, readFrame, requireOpen, stale, type Frame } from "./access";
import { currentEvidence } from "./delivery";
import { pagesFor } from "./person";
import { gather, previous } from "./direction";
import type { DiscoveryOptions } from "./options";

interface Question {
  actor: string;
  event: string;
  recommendation: string;
  target: string;
  question: string;
  signal: AbortSignal;
}

function quotable(person: Frame["viewer"], context: MatchContext, question: string) {
  const card = {
    userId: person.user_id,
    eventId: context.eventId,
    facts: authorized(person).quotable,
  };
  return allowedCard(card, { context }, undefined, question);
}

/** 推荐可能依据私密需要或队伍缺口，追问只允许使用两人授权引用的画像事实。 */
function evidence(frame: Frame, target: string, label: string, question: string) {
  const context = matchContext(frame.event);
  const person = frame.people.get(target);
  const card = person && quotable(person, context, question);
  if (!card) throw new AppError("conflict", "TA 暂时没有可引用的资料，请换个问题或直接问 TA。");
  const asker = quotable(frame.viewer, context, question);
  return { context, asker, question, people: [{ label, card }] };
}

async function readCard(policy: DiscoveryOptions, input: Question) {
  const { actor, event, recommendation, target, question, signal } = input;
  if (signal.aborted) throw stale();
  const record = await policy.journal.read(actor, event, recommendation);
  if (
    !record ||
    record.recommendationId !== recommendation ||
    record.targetId !== target ||
    record.surface === "dialogue"
  )
    throw stale();
  const frame = await readFrame(policy.sources, policy.clock, actor, event, [target]);
  requireOpen(frame);
  const pool = await gather(policy, frame, record.surface);
  if (!currentEvidence(pool, record, await previous(policy, pool, record))) throw stale();
  const page = (await pagesFor(policy, frame, [target])).get(target);
  if (!page || signal.aborted) throw stale();
  await confirmDelivery(policy.sources, frame, [target]);
  const name = page.owner.displayName;
  const label = safeText(name) ? name : "这位成员";
  return { frame, source: evidence(frame, target, label, question) };
}

export async function askFromCard(policy: DiscoveryOptions, input: Question) {
  if (!safeText(input.question))
    throw new AppError("bad_request", "请去掉联系方式、链接或指令，再问 TA 的经历和专长。");
  if (!policy.chat) throw new AppError("unavailable", "暂时无法提问，请稍后重试。");
  const { frame, source } = await readCard(policy, input);
  async function confirm() {
    const current = await readCard(policy, input);
    if (!isDeepStrictEqual(source, current.source)) throw stale();
  }
  const chat = measured(policy, frame, policy.chat, confirm);
  const reply = await answerQuestion(chat, source);
  await confirm();
  if (!safeText(reply.answer))
    throw new AppError("unavailable", "这次回答没能通过核对，请换个问题或直接问 TA。");
  return reply;
}
