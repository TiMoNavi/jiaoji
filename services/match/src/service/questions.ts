import { answerFromCards, type AnswerInput } from "../models";
import type { Presentation, PresentInput } from "../present";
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
  if (!people.length) throw new MatchError("找不到这些人，或你没有权限查看可引用的资料");
  return people;
}

function answerDraft(answer: string): Presentation {
  return {
    headline: answer,
    evidence: [],
    caveat: "",
    opener: "",
    fit: "partial",
    source: "model",
  };
}

async function checkedAnswer(runtime: MatchRuntime, input: AnswerInput) {
  const { chat, presenter } = runtime;
  const { asker, context, people } = input;
  const facts = people.flatMap((person) => person.card.facts);
  let feedback: string[] = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const answer = await answerFromCards(chat, { ...input, feedback });
      if (!answer) continue;
      const draft = answerDraft(answer);
      // 多人追问没有单张推荐卡。核对时使用与本轮回答完全相同的已授权资料。
      const unsupported = await presenter.check?.({ asker, context } as PresentInput, draft, facts);
      if (!unsupported?.length) return { answer, grounded: true };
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
