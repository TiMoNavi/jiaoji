import { CreationDraftInput, creationDraftPath, Uuid } from "@jiaoji/schema";
import {
  AppError,
  type ApiModule,
  creationSpec,
  createCreationDrafter,
  type CreationUsage,
  httpGuards,
  jsonBody,
} from "@jiaoji/server";
import { bodyLimit } from "hono/body-limit";
import type { Context } from "hono";
import type { DraftOptions } from "../drafts/types";
import { reserve } from "../drafts/quota";
import { changed, creationContext, type Readers } from "./sources";

export type CreationRoutesOptions = Readers &
  Pick<DraftOptions, "env" | "fetch" | "redis"> & {
    origin: string;
    onUsage?: (usage: CreationUsage) => void;
  };

const fallback = "可以直接填写，确认后才会保存。";
const limit = bodyLimit({
  maxSize: 8192,
  onError: () => {
    throw new AppError("payload_too_large", "内容太长，请简短描述。" + fallback);
  },
});

async function allowance(
  options: CreationRoutesOptions,
  user: string,
  verify: () => Promise<void>,
  signal: AbortSignal,
) {
  const release = await reserve(options.redis, user, {
    kind: "creation",
    dailyLimit: options.env.CREATION_DRAFT_DAILY_LIMIT,
    defaultLimit: 20,
    fallback,
  });
  try {
    // 等待 Redis 时也可能切换账号、关闭板块或撤回发布。
    signal.throwIfAborted();
    await verify();
    signal.throwIfAborted();
    return release;
  } catch (error) {
    await release();
    throw error;
  }
}

async function generate(c: Context, options: CreationRoutesOptions, user: string) {
  const { env } = options;
  const input = await jsonBody(c, CreationDraftInput);
  const spec = creationSpec(input);
  if (input.expected_user_id && input.expected_user_id.toLowerCase() !== user) throw changed();
  const key = env.DEEPSEEK_API_KEY?.trim();
  if (!key) throw new AppError("unavailable", "暂未开通起草。" + fallback);
  const request = c.req.raw;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(42000)]);
  signal.throwIfAborted();
  const { verify, references } = await creationContext({
    sources: options,
    input,
    spec,
    user,
    request,
  });
  const write = createCreationDrafter({
    key,
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-flash",
    fetch: options.fetch,
    onUsage: options.onUsage,
  });
  return write(input, references, {
    signal,
    beforeAttempt: () => allowance(options, user, () => verify(true), signal),
    afterAttempt: () => verify(),
  });
}

export function creationRoutes(options: CreationRoutesOptions): ApiModule {
  const { writer } = httpGuards(options.authenticate, options.origin);
  return (api) => {
    api.post(creationDraftPath, limit, async (c) => {
      c.header("Cache-Control", "private, no-store");
      try {
        const id = await writer(c);
        if (!Uuid.safeParse(id).success) throw new AppError("unauthorized", "请先登录");
        return c.json(await generate(c, options, id.toLowerCase()));
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError("unavailable", "暂时无法核对起草资料。" + fallback);
      }
    });
  };
}
