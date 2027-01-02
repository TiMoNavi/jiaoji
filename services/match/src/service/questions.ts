import { AppError } from "@jiaoji/server";
import { answerFromCards, checkAnswer, type AnswerInput, type ChatFn } from "../models";
import { answerLimit, questionCard } from "../question-evidence";
import { allowedCard } from "../verify";
import { MatchError } from "./results";
import type { MatchRuntime } from "./runtime";
import { dialogueFor } from "./scope";
import type { Owner } from "./types";

async function peopleForAnswer(
  runtime: MatchRuntime,
  owner: Owner,
  active: Awaited<ReturnType<typeof dialogueFor>>,
  ids: string[],
  question: string,
) {
  const { eventId, context } = active;
  const current = await Promise.all(
    [...new Set(ids)]
      .filter((id) => id !== owner.userId)
      .map(async (id) => {
        const [card, profile] = await Promise.all([
          runtime.data.card(eventId, owner.userId, id),
          runtime.data.profile(eventId, owner.userId, id, "none"),
        ]);
        if (card?.userId !== id || profile?.id !== id) return undefined;
        const safe = allowedCard(card, { context }, undefined, question);
        return safe ? { label: profile.name, card: safe } : undefined;
      }),
  );
  const people = current.filter((item): item is NonNullable<typeof item> => item !== undefined);
  const wanted = new Set(ids);
  wanted.delete(owner.userId);
  if (!people.length || people.length !== wanted.size)
    throw new MatchError("部分成员的资料或权限有变化，请重新选择要问的人");
  return people;
}

// 只检查作为主语的匿名编号。诸如“拿到第1位”“把安全放在第一位”仍按原句核对。
const anonymousSubject = /(?:^|[。！？；，,!?;\n])\s*第\s*[1１一]\s*位/u;

async function checkedAnswer(chat: ChatFn, input: AnswerInput) {
  let feedback: string[] = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const answer = await answerFromCards(chat, { ...input, feedback });
      if (!answer) continue;
      const limit = answerLimit(input.question);
      if (Array.from(answer).length > limit) {
        feedback = [`请保留必要事实和限制条件，整段不超过 ${limit} 字`];
        continue;
      }
      if (input.people.length === 1 && anonymousSubject.test(answer)) {
        feedback = ["单人回答中不使用序号"];
        continue;
      }
      const unsupported = await checkAnswer(chat, input, answer);
      if (!unsupported.length) return { answer, grounded: true };
      feedback = unsupported;
    } catch (error) {
      if (error instanceof AppError || error instanceof MatchError) throw error;
      /* 重试一次，仍不可用就只给可引用原文。 */
    }
  }
  return undefined;
}

export async function askAbout(
  runtime: MatchRuntime,
  owner: Owner,
  ids: string[],
  question: string,
) {
  const active = await dialogueFor(runtime, owner);
  const { context } = active;
  const people = await peopleForAnswer(runtime, owner, active, ids, question);
  const asker = allowedCard(active.asker, { context }, undefined, question);
  return answerQuestion(runtime.chat, { people, asker, question, context });
}

// 只放完整原话，不能为了限字省略否定或前提。多人时保留原来序号。
function fallback(input: AnswerInput) {
  const limit = 320;
  const lines = ["这点还没法确认。以下是本人原话。"];
  const many = input.people.length > 1;
  for (const [index, person] of input.people.entries()) {
    const card = questionCard(person.card, input);
    const prefix = many ? `第${index + 1}位：` : "· ";
    // 每人多给几条。只给一条时，看的人会误以为另外的事本人没写。
    let shown = 0;
    for (const fact of card?.facts ?? []) {
      const line = prefix + fact.text;
      if (Array.from([...lines, line].join("\n")).length > limit) continue;
      lines.push(line);
      if (++shown === 3) break;
    }
  }
  return lines.length > 1 ? lines.join("\n") : "现有资料不足以回答这个问题，建议直接问对方。";
}

/** 对话和刷卡各自核对来源，只有已授权且可引用的事实能进入这一步。 */
export async function answerQuestion(chat: ChatFn, input: AnswerInput) {
  const checked = await checkedAnswer(chat, input);
  if (checked) return checked;
  return { answer: fallback(input), grounded: false };
}
