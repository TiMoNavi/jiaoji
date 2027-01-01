import type { InternalApi, MATCH_INTERNAL, PROFILE_INTERNAL } from "@jiaoji/schema";
import type { Authenticate } from "../conversations";

export type Kind = "application" | "stories" | "reply";
export type DraftUsage = { kind: Kind; model: string; prompt: number; completion: number };
export interface DraftOptions {
  authenticate: Authenticate;
  matches?: Pick<InternalApi<typeof MATCH_INTERNAL>, "applicationFacts">;
  profiles?: Pick<InternalApi<typeof PROFILE_INTERNAL>, "storySources">;
  env: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  redis: {
    eval(script: string, args: { keys: string[]; arguments: string[] }): Promise<unknown>;
  };
  onUsage?: (usage: DraftUsage) => void;
}

/** 独立起草只能读取取材接口，调用模型后须重新取得同一批原话。 */
export interface DraftTask<Result> {
  kind: Kind;
  skill: string;
  tokens: number;
  dailyLimit: string | undefined;
  defaultLimit: number;
  fallback: string;
  read: () => Promise<unknown>;
  prepare: (source: unknown) => {
    prompt: object;
    check: (output: unknown) => Result;
    /** 写完后请另一个助手核对意思。返回交给它的材料，没写出可用的内容时返回 undefined。 */
    review?: (output: unknown) => { skill: string; prompt: object; problem?: string } | undefined;
  };
}
