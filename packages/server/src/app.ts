/**
 * API 服务的骨架：路由前缀、统一错误格式。各模块把自己的路由挂到这里：
 *   services/ 下各服务注册自己的路由；core（apps/api）注册页面拼装的路由。
 */
import { API_PREFIX, ApiError, apiError } from "@jiaoji/schema";
import { AppError, InternalCallError, log, withRequestId } from "@jiaoji/service-kit";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { requestId } from "hono/request-id";

export { AppError };

/** 各模块注册自己的 /api 路由：(api) => { api.route("/drafts", drafts) } */
export type ApiModule = (api: Hono) => void;

function registerRequestLog(app: Hono) {
  app.use("*", requestId());
  app.use("*", async (c, next) => {
    const started = Date.now();
    await withRequestId(c.get("requestId"), async () => {
      await next();
      // 探针每几秒一次，不记
      if (c.req.path === "/healthz" || c.req.path === "/readyz") return;
      log("info", "请求", {
        method: c.req.method,
        path: c.req.path.replace(/^\/api\/invites\/[^/]+/, "/api/invites/:code"),
        status: c.res.status,
        ms: Date.now() - started,
      });
    });
  });
}

function registerErrors(app: Hono) {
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
      log("error", "请求出错", { error: err });
      e = apiError("unavailable", "服务暂时不可用，请稍后再试");
    } else {
      log("error", "请求出错", { error: err });
      e = apiError("internal", "服务器出错了，请稍后再试");
    }
    e.body.error.request_id = c.get("requestId");
    return c.json(ApiError.parse(e.body), e.status as 400);
  });
}

export function createApp(modules: ApiModule[] = []) {
  const app = new Hono();
  registerRequestLog(app);
  // 存活：进程还在响应。依赖是否可用看 /readyz（serveService 注册）
  app.get("/healthz", (c) => c.json({ ok: true }));

  const api = new Hono();
  api.get("/health", (c) => c.json({ ok: true, service: "api" }));
  for (const register of modules) register(api);
  // 注意：Hono 在挂载时复制路由，模块必须在这之前注册
  app.route(API_PREFIX, api);
  registerErrors(app);
  return { app };
}
