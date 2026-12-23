import { describe, expect, it } from "vitest";
import { AppError, createApp } from "@jiaoji/server";

describe("API 骨架", () => {
  it("健康检查在 /api 前缀下", async () => {
    const { app } = createApp();
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, service: "api" });
  });

  it("未知路由返回统一错误格式", async () => {
    const { app } = createApp();
    const res = await app.request("/api/nope");
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { code: string; request_id: string } };
    expect(body.error.code).toBe("not_found");
    expect(body.error.request_id).toBeTruthy();
  });

  it("AppError 转成对应的 HTTP 状态码", async () => {
    const { app } = createApp([
      (api) =>
        api.get("/conflict", () => {
          throw new AppError("version_conflict", "草稿已经被更新", { current_version: 3 });
        }),
    ]);
    const res = await app.request("/api/conflict");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: { code: "version_conflict", details: { current_version: 3 } },
    });
  });
});
