import {
  ApplicationDraft,
  MATCH_INTERNAL,
  isDraftSource,
  type ApplicationDraftInput,
  type ApplicationTopic,
  type ApplicationTopics,
} from "@jiaoji/schema";
import { AppError, redactMaterial } from "@jiaoji/server";
import type { DraftOptions, DraftTask } from "./types";
import { validMessage } from "./message";

const fallback = "你可以自己写，照常发送申请。";
const reply = ApplicationDraft.pick({ message: true });

function usable(text: string) {
  return isDraftSource(text) && !/[\r\n]/u.test(text) && redactMaterial(text) === text;
}

function changed() {
  return new AppError("conflict", "现在没有这个话题，请重新打开核对。" + fallback);
}

function checked(source: unknown) {
  const { mine, theirs, topics, revision } = MATCH_INTERNAL.applicationFacts.output.parse(source);
  if (!topics || topics.revision !== revision) throw changed();
  for (const item of topics.items) {
    if (
      !item.mine ||
      !item.theirs ||
      ![item.mine, item.theirs, item.label].every(usable) ||
      (item.kind !== "mine" && !mine.includes(item.mine)) ||
      (item.kind !== "theirs" && !theirs.includes(item.theirs))
    )
      throw changed();
  }
  return { topics, mine: mine.filter(usable), theirs: theirs.filter(usable) };
}

export function topicList(source: unknown): ApplicationTopics {
  return checked(source).topics;
}

function basis(data: ReturnType<typeof checked>, selected: ApplicationTopic) {
  if (selected.kind === "hello") return { mine: selected.mine, theirs: selected.theirs };
  if (selected.kind === "mine")
    return { mine: data.mine[0], theirs: selected.theirs, need: selected.mine };
  return { mine: selected.mine, theirs: data.theirs[0], need: selected.theirs };
}

function prepare(source: unknown, input: ApplicationDraftInput) {
  const data = checked(source);
  const { items, automatic, revision } = data.topics;
  // 旧客户端没选话题时也只接受本场本人有匹配需要的情况，不能按第一项兜底。
  const topic = input.topic ?? (input.recommendation_id ? automatic : null);
  const selected = items.find((item) => item.kind === topic);
  if (!selected || (input.topic && input.revision !== revision)) throw changed();
  const facts = basis(data, selected);
  if (!facts.mine || !facts.theirs) throw changed();
  return {
    prompt: { topic, ...facts, variant: input.variant ?? 0 },
    check(raw: unknown) {
      // 依据来自本次读取，不允许模型重填、替换或拼接原话。
      const draft = ApplicationDraft.parse({ ...facts, ...reply.parse(raw) });
      if (!validMessage(draft, selected.kind)) throw new Error("申请依据不符");
      return draft;
    },
  };
}

export function application(
  options: DraftOptions,
  user_id: string,
  input: ApplicationDraftInput,
): DraftTask<ApplicationDraft> {
  const { event_id, target_id, recommendation_id, origin } = input;
  if (target_id.toLowerCase() === user_id.toLowerCase())
    throw new AppError("forbidden", "请重新选择想认识的人");
  const reference = origin ? { origin } : { recommendation_id };
  return {
    kind: "application",
    skill: "jiaoji-application-writer",
    tokens: 320,
    defaultLimit: 60,
    dailyLimit: options.env.DRAFT_APPLICATION_DAILY_LIMIT,
    fallback,
    read: async () =>
      options.matches?.applicationFacts({ ...reference, event_id, target_id, user_id }),
    prepare: (source) => prepare(source, input),
  };
}
