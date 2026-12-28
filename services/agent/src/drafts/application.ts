import {
  ApplicationDraft,
  MATCH_INTERNAL,
  draftExtracts,
  type ApplicationDraftInput,
} from "@jiaoji/schema";
import { AppError, redactMaterial } from "@jiaoji/server";
import type { DraftOptions, DraftTask } from "./types";
import { validMessage } from "./message";

const fallback = "你可以自己写，照常发送申请。";

function choices(lines: string[]) {
  return lines
    .flatMap((line) => {
      if (redactMaterial(line) !== line || /[\r\n]/u.test(line)) return [];
      return draftExtracts(line, 34).filter((text) => Array.from(text).length >= 2);
    })
    .slice(0, 24);
}

function prepare(source: unknown, variant: number) {
  const facts = MATCH_INTERNAL.applicationFacts.output.parse(source);
  const mine = choices(facts.mine);
  const theirs = choices(facts.theirs);
  if (!mine.length || !theirs.length)
    throw new AppError("unavailable", "双方暂时没有合适的可引用内容。" + fallback);
  return {
    prompt: { mine, theirs, variant },
    check(raw: unknown) {
      const draft = ApplicationDraft.parse(raw);
      if (!mine.includes(draft.mine) || !theirs.includes(draft.theirs) || !validMessage(draft))
        throw new Error("申请依据不符");
      return draft;
    },
  };
}

export function application(
  options: DraftOptions,
  user_id: string,
  { variant = 0, ...source }: ApplicationDraftInput,
): DraftTask<ApplicationDraft> {
  if (source.target_id.toLowerCase() === user_id.toLowerCase())
    throw new AppError("forbidden", "请重新选择想认识的人");
  return {
    kind: "application",
    skill: "jiaoji-application-writer",
    tokens: 320,
    defaultLimit: 60,
    dailyLimit: options.env.DRAFT_APPLICATION_DAILY_LIMIT,
    fallback,
    read: async () => options.matches?.applicationFacts({ ...source, user_id }),
    prepare: (facts) => prepare(facts, variant),
  };
}
