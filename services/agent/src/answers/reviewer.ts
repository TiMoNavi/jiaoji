import { accept, type Verdict } from "../verdict";
import type { Evidence } from "./evidence";
import { problemIn } from "./rules";

export type Draft = {
  question: string;
  text: string;
  data?: Evidence;
  /** 给核对助手的本轮情况，例如“这次没有找到合适的人” */
  note?: string;
};
export type Reviewer = (draft: Draft & { problem?: string }) => Promise<Verdict>;

/**
 * 没问题的回复原样交付，只有出错的地方才改。核对不了或改完仍不对时返回 undefined，由调用者给兜底的话。
 * 有问题但没配核对服务时，宁可给兜底，也不把没核对过的人物事实发出去。
 */
export async function reviewed(reviewer: Reviewer | undefined, draft: Draft) {
  const { text, data, question } = draft;
  const problem = problemIn(text, data, question);
  const result = await reviewer?.({ ...draft, problem }).catch((error: unknown) => {
    console.warn("回复核对没完成", error instanceof Error ? error.name : "未知错误");
    return undefined;
  });
  if (!result) return;
  const kept = result.ok || accept(result, text, problem);
  // 手上没有人物资料却点了名，没有依据可以改对，直接用兜底的话。
  if (!kept && !data) return;
  const answer = kept ? text : result.reply;
  return problemIn(answer, data, question) ? undefined : answer;
}
