import type { MatchServiceOptions } from "./types";
import { createMatchModels, createPresenter } from "../models";
import type { InMemoryExposure } from "../exposure";
import type { MatchCard } from "../types";
import type { RecallIndex } from "../recall";

export function createMatchRuntime(options: MatchServiceOptions) {
  const { data, chat, sessions } = options;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const models = createMatchModels(chat);
  const presenter = createPresenter(chat);
  /** 没给账本时计在进程内，按天一份（只适合单实例和测试） */
  const ledgers = new Map<string, InMemoryExposure>();
  /** 召回索引：每场活动缓存一分钟，成员资料变化后最多一分钟生效 */
  const indexes = new Map<
    string,
    { at: number; viewer: string; cards: MatchCard[]; index: RecallIndex }
  >();
  return { options, data, chat, sessions, now, random, models, presenter, ledgers, indexes };
}

export type MatchRuntime = ReturnType<typeof createMatchRuntime>;
