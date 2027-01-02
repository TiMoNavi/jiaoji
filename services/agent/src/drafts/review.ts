import type { Reviewer } from "../answers/reviewer";
import { complete } from "./model";
import type { DraftOptions } from "./types";
import { readVerdict } from "../verdict";

/**
 * 对话由 LibreChat 运行，这里只在回复发出去之前看一遍人物和人数说得对不对。
 * 一次出结果，没有工具和历史，不能代替助手回答。只在 index.ts 接线。
 */
export function createReviewer(options: Pick<DraftOptions, "env" | "fetch" | "onUsage">): Reviewer {
  return async ({ question, text, data, note, problem }) => {
    const task = {
      kind: "reply",
      skill: "jiaoji-reply-editor",
      tokens: 800,
      fallback: "",
    } as const;
    const prompt = {
      question,
      draft: text,
      kind: data?.kind ?? "none",
      facts: data?.facts ?? [],
      note,
      problem,
    };
    return readVerdict(await complete(options, task, prompt, AbortSignal.timeout(8_000)));
  };
}
