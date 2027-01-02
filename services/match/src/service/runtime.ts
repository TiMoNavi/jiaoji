import type { MatchServiceOptions } from "./types";
import { createMatchModels, createPresenter } from "../models";
import type { InMemoryExposure } from "../exposure";

export function createMatchRuntime(options: MatchServiceOptions) {
  const { data, chat, sessions } = options;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const models = createMatchModels(chat);
  const presenter = createPresenter(chat);
  /** 没给账本时计在进程内，按天一份（只适合单实例和测试） */
  const ledgers = new Map<string, InMemoryExposure>();
  return { options, data, chat, sessions, now, random, models, presenter, ledgers };
}

export type MatchRuntime = ReturnType<typeof createMatchRuntime>;
