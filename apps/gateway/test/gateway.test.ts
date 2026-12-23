import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createGateway } from "../src/app";
import { upstreamFor, upstreamsFromEnv } from "../src/routes";

let server: Server;
let origin: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === "/api/auth/login") {
      res.writeHead(302, { location: "https://id.test/login", "set-cookie": ["a=1", "b=2"] });
      return res.end();
    }
    if (req.url === "/api/conversations/1/stream") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("data: 1\n\n");
      return; // 故意不结束：网关必须边收边发
    }
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          url: req.url,
          method: req.method,
          headers: req.headers,
          body: Buffer.concat(chunks).toString(),
        }),
      );
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const gateway = () => createGateway({ upstreams: { core: origin } });

describe("网关", () => {
  it("请求体、查询串、Cookie 和 Origin 原样转给上游，去掉内部头", async () => {
    const response = await gateway().request("/api/events/1?x=%E4%B8%AD", {
      method: "POST",
      headers: { cookie: "s=1", origin: "https://site.test", "x-internal-user": "someone-else" },
      body: "你好",
    });
    const seen = (await response.json()) as {
      url: string;
      method: string;
      body: string;
      headers: Record<string, string>;
    };
    expect(seen).toMatchObject({ url: "/api/events/1?x=%E4%B8%AD", method: "POST", body: "你好" });
    expect(seen.headers).toMatchObject({ cookie: "s=1", origin: "https://site.test" });
    expect(seen.headers).not.toHaveProperty("x-internal-user");
  });

  it("重定向不代为跟随，多个 Set-Cookie 都保留", async () => {
    const response = await gateway().request("/api/auth/login");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://id.test/login");
    expect(response.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
  });

  it("流式响应在上游结束前就能读到", async () => {
    const response = await gateway().request("/api/conversations/1/stream");
    const reader = response.body!.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toBe("data: 1\n\n");
    await reader.cancel();
  });

  it("只对外开放 /api，/mcp 和内部接口是 404", async () => {
    for (const path of ["/mcp/profile", "/internal/cards"]) {
      expect((await gateway().request(path, { method: "POST" })).status).toBe(404);
    }
  });

  it("上游连不上时返回 502 和统一错误格式", async () => {
    const app = createGateway({ upstreams: { core: "http://127.0.0.1:1" } });
    const response = await app.request("/api/health");
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: { code: "internal" } });
  });

  it("按前缀切到独立服务，相似的前缀和拼装接口仍走 core", () => {
    const upstreams = upstreamsFromEnv({
      UPSTREAM_CORE: "http://core:4000",
      UPSTREAM_EVENT: "http://event:4002/",
    });
    expect(upstreamFor("/api/events/1", upstreams)).toBe("http://event:4002");
    expect(upstreamFor("/api/invites/abc", upstreams)).toBe("http://event:4002");
    expect(upstreamFor("/api/events-export", upstreams)).toBe("http://core:4000");
    expect(upstreamFor("/api/me", upstreams)).toBe("http://core:4000");
  });
});

describe("画像服务的路由", () => {
  const upstreams = { core: "http://core", services: { profile: "http://profile" } };
  it("只有画像自己的子路径转给它", () => {
    for (const path of ["/api/me/profile/draft", "/api/profiles/alice/page"]) {
      expect(upstreamFor(path, upstreams)).toBe("http://profile");
    }
    for (const path of ["/api/me/profile", "/api/profiles/alice", "/api/me"]) {
      expect(upstreamFor(path, upstreams)).toBe("http://core");
    }
  });
});
