import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SERVICE_HOSTS, type ServiceHost } from "@jiaoji/schema";
import { registrationInviteHeader } from "@jiaoji/server";
import { memoryRateLimiter } from "@jiaoji/service-kit";
import { createGateway } from "../src/app";
import { routeFor } from "../src/routes";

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

function targets(url = origin) {
  return {
    urls: Object.fromEntries(SERVICE_HOSTS.map((host) => [host, url])) as Record<
      ServiceHost,
      string
    >,
    local: async (request: Request) => Response.json({ path: new URL(request.url).pathname }),
    join: vi.fn(async () => ({ state: "active" })),
  };
}
const gateway = () => createGateway(targets());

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
});

describe("网关的入口与错误处理", () => {
  it("只对外开放 /api，/mcp 和内部接口是 404", async () => {
    for (const path of [
      "/mcp/profile",
      "/mcp/material",
      "/internal/cards",
      "/internal/tools/run",
    ]) {
      expect((await gateway().request(path, { method: "POST" })).status).toBe(404);
    }
  });

  it("上游连不上时返回 502 和统一错误格式", async () => {
    const app = createGateway(targets("http://127.0.0.1:1"));
    const response = await app.request("/api/events/1");
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: { code: "internal" } });
  });

  it("按前缀切到业务模块，相似的前缀和拼装接口仍在本地", () => {
    expect(routeFor("/api/events/1")).toBe("event");
    expect(routeFor("/api/events/1/home")).toBeUndefined();
    expect(routeFor("/api/events/1/home/other")).toBe("event");
    expect(routeFor("/api/events/1/homes")).toBe("event");
    expect(routeFor("/api/invites/abc")).toBe("share");
    expect(routeFor("/api/events-export")).toBeUndefined();
    expect(routeFor("/api/me")).toBeUndefined();
  });
});

it("入口内拼装保留查询、来源、会话和请求体，过滤外部传入的内部头，不调用 HTTP", async () => {
  const local = vi.fn(async (request: Request) => Response.json(await request.json()));
  const fetch = vi.fn<typeof globalThis.fetch>();
  const app = createGateway({ ...targets(), local, fetch });
  const result = await app.request("/api/me/avatar/material?view=full", {
    method: "POST",
    headers: {
      origin: "https://site.test",
      cookie: "test=1",
      "x-internal-user": "ignored",
      "x-request-id": "not-ours",
      [registrationInviteHeader]: "invalid",
    },
    body: JSON.stringify({ material_id: "sample" }),
  });
  expect(await result.json()).toEqual({ material_id: "sample" });
  const [request] = local.mock.calls[0]!;
  expect(new URL(request.url).search).toBe("?view=full");
  expect(request.method).toBe("POST");
  expect(request.headers.get("cookie")).toBe("test=1");
  expect(request.headers.get("origin")).toBe("https://site.test");
  expect(request.headers.get("x-request-id")).not.toBe("not-ours");
  expect(request.headers.has("x-internal-user")).toBe(false);
  expect(request.headers.has(registrationInviteHeader)).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  ["/auth/register", "GET"],
  ["/auth/register/other", "POST"],
  ["/events/1", "POST"],
  ["/me", "POST"],
])("非注册成功路径 %s %s 不采纳也不传递交接头", async (suffix, method) => {
  const id = crypto.randomUUID();
  const headers = { [registrationInviteHeader]: id + ".TEST88" };
  const answer = async () => Response.json({ id }, { headers, status: 201 });
  const options = targets();
  const app = createGateway({ ...options, local: answer, fetch: answer });
  const response = await app.request("/api" + suffix, { method });
  expect(response.headers.has(registrationInviteHeader)).toBe(false);
  expect(await response.json()).toEqual({ id });
  expect(options.join).not.toHaveBeenCalled();
});

it.each([
  ["/account/me", "identity"],
  ["/me/onboarding", "identity"],
  ["/materials", "file"],
  ["/events/1", "event"],
  ["/events/1/activities", "event"],
  ["/events/1/roster", "event"],
  ["/events/1/notifications/a/read", "event"],
  ["/invites/code", "event"],
  ["/invites/code/join", "event"],
  ["/conversations", "agent"],
  ["/assistants", "agent"],
  ["/match", "match"],
  ["/contacts", "contact"],
  ["/profiles/paper/page", "profile"],
])("浏览器原路径 %s 只交给 %s 进程", async (path, host) => {
  const options = targets();
  for (const key of SERVICE_HOSTS) options.urls[key] = "http://" + key;
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 204 }));
  const app = createGateway({ ...options, fetch });
  expect((await app.request("/api" + path)).status).toBe(204);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    "http://" + host + "/api" + path,
    expect.anything(),
  );
});

describe("活动服务的路由", () => {
  it("站内信读取由入口复核，本人已读操作仍走通知模块，不截断相邻路径", () => {
    for (const suffix of ["", "/a/open"])
      expect(routeFor("/api/events/1/notifications" + suffix)).toBeUndefined();
    for (const suffix of ["/a/read", "/read-all"])
      expect(routeFor("/api/events/1/notifications" + suffix, "POST")).toBe("notify");
    expect(routeFor("/api/events/1/notifications-other")).toBe("event");
  });
  it("准备交付名单时由入口复核，报名和成员操作仍交给 signup", () => {
    for (const path of [
      "/api/events/1/leave",
      "/api/events/1/members/2/duties",
      "/api/invites/abc/join",
    ]) {
      expect(routeFor(path)).toBe("signup");
    }
    for (const path of ["/api/events/1/members", "/api/invites/abc/people"]) {
      expect(routeFor(path)).toBeUndefined();
      expect(routeFor(path, "HEAD")).toBeUndefined();
    }
    expect(routeFor("/api/events/1")).toBe("event");
    for (const path of ["/api/invites/abc", "/api/invites/abc/poster/2", "/api/events/1/poster"]) {
      expect(routeFor(path)).toBe("share");
    }
  });
});

it.each([
  ["GET", "/events/by-conversation/second", "agent"],
  ["POST", "/events/first/conversation", "agent"],
  ["POST", "/events/first/conversation/second/review", "agent"],
  ["GET", "/events/first/conversations", "event"],
  ["POST", "/events/first/conversation/second/other", "event"],
  ["GET", "/events/first/notifications", "local"],
  ["GET", "/events/first/notifications/second/open", "local"],
  ["POST", "/events/first/notifications/second/read", "event"],
  ["POST", "/events/first/notifications/read-all", "event"],
  ["GET", "/contacts/requests", "contact"],
  ["POST", "/contacts/requests", "local"],
  ["PATCH", "/contacts/requests/first", "contact"],
  ["GET", "/invites/sample/people", "local"],
  ["GET", "/events/first/members", "local"],
  ["PATCH", "/events/first/members/second", "event"],
])("%s %s 保留旧地址并交给 %s", async (method, path, host) => {
  const options = targets();
  for (const key of SERVICE_HOSTS) options.urls[key] = "http://" + key;
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 204 }));
  const local = vi.fn(options.local);
  const app = createGateway({ ...options, local, fetch });
  const response = await app.request("/api" + path + "?trace=1", { method });
  if (host === "local") {
    expect(await response.json()).toEqual({ path: "/api" + path });
    expect(fetch).not.toHaveBeenCalled();
    return;
  }
  expect(local).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    "http://" + host + "/api" + path + "?trace=1",
    expect.objectContaining({ method }),
  );
});

describe("画像服务的路由", () => {
  it("只有画像自己的子路径转给它", () => {
    for (const path of ["/api/me/profile/draft", "/api/profiles/alice/page"]) {
      expect(routeFor(path)).toBe("profile");
    }
    for (const path of ["/api/me/profile", "/api/profiles/alice", "/api/me"]) {
      expect(routeFor(path)).toBeUndefined();
    }
  });
});

describe("限流", () => {
  const gateway = () =>
    createGateway({
      ...targets(),
      limits: {
        session: memoryRateLimiter({ limit: 2, windowMs: 60_000 }),
        address: memoryRateLimiter({ limit: 4, windowMs: 60_000 }),
      },
      addressOf: (request) => request.headers.get("x-test-address") ?? undefined,
    });
  const call = (app: ReturnType<typeof createGateway>, cookie: string, address = "10.0.0.1") =>
    app.request("/api/me", { headers: { cookie, "x-test-address": address } });

  it("一个会话超限回 429，同一地址的别人不受影响", async () => {
    const app = gateway();
    expect((await call(app, "s=a")).status).toBe(200);
    expect((await call(app, "s=a")).status).toBe(200);
    const limited = await call(app, "s=a");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("60");
    expect(await limited.json()).toMatchObject({ error: { code: "rate_limited" } });
    expect((await call(app, "s=b")).status).toBe(200);
  });

  it("换着会话刷也过不了地址上限", async () => {
    const app = gateway();
    for (const n of [1, 2, 3, 4]) expect((await call(app, `s=${n}`)).status).toBe(200);
    expect((await call(app, "s=5")).status).toBe(429);
    expect((await call(app, "s=5", "10.0.0.2")).status).toBe(200);
  });
});
