/**
 * API 服务的骨架：路由前缀、统一错误格式。各模块把自己的路由挂到这里：
 *   apps/api/src/agent/（10）· auth/、account/（11）· materials/（12）· profile/（21）· events/（30）· mcp/（10 网关）
 */
import { API_PREFIX, ApiError, apiError } from "@jiaoji/schema";
import type { ApiErrorCode } from "@jiaoji/schema";
import { InternalCallError } from "@jiaoji/service-kit";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { requestId } from "hono/request-id";

/** 在处理函数里抛出，统一转成 { error: { code, message, details } } */
export class AppError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

/** 各模块注册自己的 /api 路由：(api) => { api.route("/drafts", drafts) } */
export type ApiModule = (api: Hono) => void;

export function createApp(modules: ApiModule[] = []) {
  const app = new Hono();
  app.use("*", requestId());

  const api = new Hono();
  api.get("/health", (c) => c.json({ ok: true, service: "api" }));
  for (const register of modules) register(api);
  // 注意：Hono 在挂载时复制路由，模块必须在这之前注册
  app.route(API_PREFIX, api);

  app.notFound((c) => {
    const e = apiError("not_found", "接口不存在");
    e.body.error.request_id = c.get("requestId");
    return c.json(e.body, 404);
  });

  app.onError((err, c) => {
    let e;
    if (err instanceof AppError) e = apiError(err.code, err.message, err.details);
    else if (err instanceof HTTPException && err.status < 500)
      e = apiError(err.status === 401 ? "unauthorized" : "bad_request", err.message);
    else if (err instanceof InternalCallError) {
      console.error(err);
      e = apiError("unavailable", "服务暂时不可用，请稍后再试");
    } else {
      console.error(err);
      e = apiError("internal", "服务器出错了，请稍后再试");
    }
    e.body.error.request_id = c.get("requestId");
    return c.json(ApiError.parse(e.body), e.status as 400);
  });

  return { app };
}
