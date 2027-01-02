import { answerFromCards, checkAnswer, type AnswerInput } from "../models";
import { allowedCard, modelText } from "../verify";
import { MatchError } from "./results";
import type { MatchRuntime } from "./runtime";
import { dialogueFor } from "./scope";
import { clip } from "./text";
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

async function checkedAnswer(runtime: MatchRuntime, input: AnswerInput) {
  const { chat } = runtime;
  let feedback: string[] = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const answer = await answerFromCards(chat, { ...input, feedback });
      if (!answer) continue;
      const unsupported = await checkAnswer(chat, input, answer);
      if (!unsupported.length) return { answer, grounded: true };
      feedback = unsupported;
    } catch {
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
  const checked = await checkedAnswer(runtime, { people, asker, question, context });
  if (checked) return checked;
  const lines = people.flatMap((person) => [
    `${modelText(person.label, context) || "这位成员"} 自己写的：`,
    ...person.card.facts.slice(0, 3).map((fact) => `· ${clip(fact.text, 160)}`),
  ]);
  return {
    answer: `这个我没法从资料里确认，下面是 TA 自己写的，你可以直接问 TA：\n${lines.join("\n")}`,
    grounded: false,
  };
}
