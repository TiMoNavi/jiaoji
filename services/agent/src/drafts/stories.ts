import {
  PROFILE_INTERNAL,
  StoryDrafts,
  draftExtracts,
  isStoryExtract,
  type StoryDraftInput,
} from "@jiaoji/schema";
import { AppError, redactMaterial } from "@jiaoji/server";
import type { DraftOptions, DraftTask } from "./types";

const fallback = "也可以保留原文，直接发布。";
type Source = { text: string; fact_id: string; rev: number };

function reviewed(raw: unknown, originals: Source[]) {
  if (!raw || typeof raw !== "object" || !("items" in raw) || !Array.isArray(raw.items))
    throw new Error("经历短句不可用");
  if (!raw.items.length || raw.items.length > originals.length) throw new Error("数量不符");
  const seen = new Set<number>();
  return raw.items.map((item: unknown) => {
    if (!item || typeof item !== "object" || !("n" in item) || typeof item.n !== "number")
      throw new Error("缺少原文序号");
    const original = originals[item.n - 1];
    if (!original || !Number.isInteger(item.n) || seen.has(item.n))
      throw new Error("原文序号重复或越界");
    seen.add(item.n);
    if (
      !("text" in item) ||
      typeof item.text !== "string" ||
      !isStoryExtract(original.text, item.text)
    )
      throw new Error("短句缺少原文依据");
    return { fact_id: original.fact_id, rev: original.rev, text: item.text };
  });
}

function prepare(source: unknown, input: StoryDraftInput) {
  const { draft_version, items } = PROFILE_INTERNAL.storySources.output.parse(source);
  const ids = new Set(items.map((item) => item.fact_id));
  if (
    draft_version !== input.draft_version ||
    ids.size !== items.length ||
    ids.size !== input.fact_ids.length ||
    !input.fact_ids.every((id) => ids.has(id))
  )
    throw new AppError("version_conflict", "经历有变化，请刷新草稿后再试。");
  const originals = items.filter((item) => redactMaterial(item.text) === item.text);
  const choices = originals
    .map(({ text }, i) => ({
      n: i + 1,
      options: draftExtracts(text, 20).slice(0, 12),
    }))
    .filter((item) => item.options.length);
  if (!choices.length) throw new AppError("unavailable", "这些经历不适合压缩成短句。" + fallback);
  return {
    prompt: { items: choices },
    check: (raw: unknown) => StoryDrafts.parse({ draft_version, items: reviewed(raw, originals) }),
  };
}

export function stories(
  options: DraftOptions,
  user_id: string,
  input: StoryDraftInput,
): DraftTask<StoryDrafts> {
  return {
    kind: "stories",
    skill: "jiaoji-story-editor",
    tokens: 1800,
    defaultLimit: 24,
    dailyLimit: options.env.DRAFT_STORY_DAILY_LIMIT,
    fallback,
    read: async () => options.profiles?.storySources({ ...input, user_id }),
    prepare: (source) => prepare(source, input),
  };
}
