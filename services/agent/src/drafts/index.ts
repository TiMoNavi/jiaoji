import { isDeepStrictEqual } from "node:util";
import {
  ApplicationDraftInput,
  StoryDraftInput,
  Uuid,
  applicationDraftPath,
  storyDraftPath,
} from "@jiaoji/schema";
import { AppError, httpGuards, jsonBody, type ApiModule } from "@jiaoji/server";
import { bodyLimit } from "hono/body-limit";
import type { Context } from "hono";
import { application } from "./application";
import { complete } from "./model";
import { reserve } from "./quota";
import { stories } from "./stories";
import type { DraftOptions, DraftTask } from "./types";

const limit = bodyLimit({
  maxSize: 4096,
  onError: () => {
    throw new AppError("payload_too_large", "起草请求过长，请重新打开");
  },
});

async function identify(c: Context, options: DraftOptions) {
  c.header("Cache-Control", "private, no-store");
  const origin = options.env.AUTH_PUBLIC_ORIGIN;
  if (!origin) throw new AppError("unavailable", "暂时无法核对本站来源，可手写申请或保留原文");
  const writer = httpGuards(
    (request) => options.authenticate(request).catch(() => null),
    new URL(origin).origin,
  ).writer;
  const id = await writer(c);
  if (!Uuid.safeParse(id).success) throw new AppError("unauthorized", "请先登录");
  return id;
}

function changed() {
  return new AppError("conflict", "资料或权限有变化，请重新打开核对。");
}

async function sourceOf(task: DraftTask<unknown>) {
  try {
    const source = await task.read();
    if (!source) throw new Error("缺少取材服务");
    return structuredClone(source);
  } catch (error) {
    if (error instanceof AppError && ["conflict", "version_conflict"].includes(error.code))
      throw changed();
    throw new AppError("unavailable", "暂时无法核对可用资料。" + task.fallback);
  }
}

async function execute<Result>(
  options: DraftOptions,
  request: Request,
  userId: string,
  task: DraftTask<Result>,
  signal: AbortSignal,
) {
  const source = await sourceOf(task);
  const { prompt, check } = task.prepare(source);
  signal.throwIfAborted();
  if (!options.env.DEEPSEEK_API_KEY?.trim())
    throw new AppError("unavailable", "暂未开通起草。" + task.fallback);
  const release = await reserve(options.redis, userId, task);
  const reply = await complete(options, task, prompt, signal)
    .catch(() => {
      throw new AppError("unavailable", "暂时没写好。" + task.fallback);
    })
    .finally(release);
  signal.throwIfAborted();
  const draft = check(reply);
  const [current, latest] = await Promise.all([
    options.authenticate(request).catch(() => null),
    sourceOf(task),
  ]);
  if (userId !== current || !isDeepStrictEqual(source, latest)) throw changed();
  signal.throwIfAborted();
  return draft;
}

async function run<Result>(
  options: DraftOptions,
  c: Context,
  userId: string,
  task: DraftTask<Result>,
) {
  const request = c.req.raw;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(18_000)]);
  const failed = new AppError("unavailable", "暂时没写好。" + task.fallback);
  let interrupt: () => void;
  const timeout = new Promise<never>((_, reject) => {
    interrupt = () => reject(failed);
    signal.addEventListener("abort", interrupt, { once: true });
  });
  try {
    signal.throwIfAborted();
    return await Promise.race([execute(options, request, userId, task, signal), timeout]);
  } catch (error) {
    // 不转发上游正文、凭据或可能包含原始资料的解析错误。
    if (error instanceof AppError) throw error;
    throw failed;
  } finally {
    signal.removeEventListener("abort", interrupt!);
  }
}

export function draftRoutes(options: DraftOptions): ApiModule {
  return (api) => {
    api.post(applicationDraftPath, limit, async (c) => {
      const id = await identify(c, options);
      const input = await jsonBody(c, ApplicationDraftInput);
      return c.json(await run(options, c, id, application(options, id, input)));
    });
    api.post(storyDraftPath, limit, async (c) => {
      const id = await identify(c, options);
      const { owner_id, ...input } = await jsonBody(c, StoryDraftInput).catch((error: unknown) => {
        if (error instanceof AppError && error.code === "validation_failed")
          throw new AppError(
            error.code,
            "经历信息有误，请重新打开画像预览并核对账号和内容。",
            error.details,
          );
        throw error;
      });
      if (owner_id !== undefined && owner_id.toLowerCase() !== id.toLowerCase())
        throw new AppError("conflict", "登录账号已变化，请重新打开画像预览再提炼短句。");
      return c.json(await run(options, c, id, stories(options, id, input)));
    });
  };
}
