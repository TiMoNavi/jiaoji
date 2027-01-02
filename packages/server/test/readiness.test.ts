import { addReadiness, createApp } from "@jiaoji/server";
import { describe, expect, it } from "vitest";

describe("存活和就绪", () => {
  it("依赖都在时就绪", async () => {
    const { app } = createApp();
    addReadiness(app, { database: async () => 1 });
    expect((await app.request("/healthz")).status).toBe(200);
    expect((await app.request("/readyz")).status).toBe(200);
  });

  it("依赖挂了回 503 并点名，不带错误细节；存活不受影响", async () => {
    const { app } = createApp();
    addReadiness(app, {
      database: async () => 1,
      redis: async () => {
        throw new Error("connect ECONNREFUSED 10.0.0.9:6379");
      },
    });
    const response = await app.request("/readyz");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, failed: ["redis"] });
    expect((await app.request("/healthz")).status).toBe(200);
  });
});
