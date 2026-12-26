import type { MatchRuntime } from "./runtime";
import type { Owner } from "./types";
import { MatchError } from "./results";
import type { MatchCard } from "../types";
import { answerFromCards } from "../models";
import type { Presentation } from "../present";
import { eventOf } from "./scope";
import { sessionKey } from "./sessions";
import { clip } from "./text";
import { redactForModel } from "../safety";

async function peopleForAnswer(
  runtime: MatchRuntime,
  owner: Owner,
  eventId: string,
  ids: string[],
) {
  const { data } = runtime;

  const people = (
    await Promise.all(
      [...new Set(ids)].map(async (id) => {
        const [card, profile] = await Promise.all([
          data.card(eventId, owner.userId, id),
          data.profile(eventId, owner.userId, id, "none"),
        ]);
        return card && profile ? { label: profile.name, card } : undefined;
      }),
    )
  ).filter((p): p is NonNullable<typeof p> => p !== undefined);
  if (people.length === 0) throw new MatchError("找不到这些人，或你没有权限查看");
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
  } as Presentation;
}
async function checkedAnswer(
  runtime: MatchRuntime,
  people: Awaited<ReturnType<typeof peopleForAnswer>>,
  asker: MatchCard | undefined,
  question: string,
) {
  const { chat, presenter } = runtime;

  const facts = people.flatMap((p) => p.card.facts);
  let feedback: string[] = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const answer = await answerFromCards(chat, {
        question,
        people,
        ...(asker ? { asker } : {}),
        feedback,
      });
      if (!answer) continue;
      const draft = answerDraft(answer);
      const unsupported =
        (await presenter.check?.(
          { asker } as Parameters<NonNullable<typeof presenter.check>>[0],
          draft,
          facts,
        )) ?? [];
      if (unsupported.length === 0) return { answer, grounded: true };
      feedback = unsupported;
    } catch {
      /* 重试一次 */
    }
  }
  return undefined;
}

/** 回答关于某几个人的问题：只依据 TA 们自己写的资料，并核对；核对不过重写一次，仍不过就给原文 */
export async function askAbout(
  runtime: MatchRuntime,
  owner: Owner,
  ids: string[],
  question: string,
) {
  const { sessions, data } = runtime;

  const eventId = await eventOf(runtime, owner);
  const state = await sessions.get(sessionKey(owner));
  const asker = (await data.ownCard(eventId, owner.userId)) ?? state.asker;
  const people = await peopleForAnswer(runtime, owner, eventId, ids);
  const checked = await checkedAnswer(runtime, people, asker, question);
  if (checked) return checked;
  const lines = people.flatMap((p) => [
    `${p.label} 自己写的：`,
    ...p.card.facts.slice(0, 3).map((f) => `· ${clip(redactForModel(f.text), 160)}`),
  ]);
  return {
    answer: `这个我没法从资料里确认，下面是 TA 自己写的，你可以直接问 TA：\n${lines.join("\n")}`,
    grounded: false,
  };
}
