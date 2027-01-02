import { describe, expect, it, vi } from "vitest";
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

it("本地拼装名单时日志不含邀请码或查询参数", async () => {
  const { app } = createApp([
    (api) => api.get("/invites/:code/people", (c) => c.json({ ok: true })),
  ]);
  const records = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  try {
    const response = await app.request("/api/invites/FAKE78/people?code=TEST77");
    expect(response.status).toBe(200);
    const logged = records.mock.calls.map((args) => String(args[0])).join("");
    expect(logged).toContain("/api/invites/:code/people");
    expect(logged).not.toMatch(/FAKE78|TEST77/);
  } finally {
    records.mockRestore();
  }
});
