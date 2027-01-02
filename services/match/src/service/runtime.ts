import type { MatchServiceOptions } from "./types";
import { createMatchModels, createPresenter } from "../models";
import type { InMemoryExposure } from "../exposure";

export function createMatchRuntime(options: MatchServiceOptions) {
  const { data, chat, sessions } = options;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  // 活动对话只取结构化判断。沿用同一提示、同一批候选人及显式指定的评估模式。
  const models = createMatchModels(
    options.delivery ? (request) => chat({ thinking: false, ...request }) : chat,
  );
  /** 没给账本时计在进程内，按天一份（只适合单实例和测试） */
  const ledgers = new Map<string, InMemoryExposure>();
  return { options, data, chat, sessions, now, random, models, ledgers };
}

export type MatchRuntime = ReturnType<typeof createMatchRuntime>;

// 每次选好人再计时。改写和核对也算在内，到时由 present 用已核实的原话兜底。
export function startPresentation({ chat }: MatchRuntime) {
  const presentationSignal = AbortSignal.timeout(3_500);
  return createPresenter((request) => {
    presentationSignal.throwIfAborted();
    return chat({ ...request, presentationSignal });
  });
}
