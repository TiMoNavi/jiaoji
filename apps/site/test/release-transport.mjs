// 用正式构建的路由器直接渲染文档，静态文件只从本次产物读取。
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { Socket } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { handle, icon, media } from "./share-fixtures.mjs";

const site = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const types = {
  css: "text/css",
  js: "text/javascript",
  woff2: "font/woff2",
  svg: "image/svg+xml",
  png: "image/png",
};
const loadFixture = globalThis.fetch;

async function staticFile(path) {
  if (path === icon) {
    const image = await readFile(join(site, "../app/public/avatars/default-circle.png"));
    return new Response(image, { headers: { "Content-Type": "image/png" } });
  }
  const file = path.match(
    /^\/site-assets\/_next\/static\/((?:[a-z0-9_.-]+\/)+[a-z0-9_.~-]+\.(js|css|woff2|png|svg))$/i,
  );
  if (!file || file[1].includes("..")) return new Response(null, { status: 404 });
  const asset = await readFile(join(site, ".next/static", file[1]));
  return new Response(asset, { headers: { "Content-Type": types[file[2]] } });
}

function responseHeaders(res) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(res.getHeaders())) {
    if (["content-encoding", "content-length", "transfer-encoding", "connection"].includes(name))
      continue;
    if (value !== undefined) headers.set(name, String(value));
  }
  return headers;
}

async function renderDocument(task) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("等待匿名页面的正式响应超时")), 15000);
  });
  try {
    await Promise.race([task, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function render(handler, address, options) {
  const { createRequestResponseMocks } = require("next/dist/server/lib/mock-request");
  const bytes = [];
  const { req, res } = createRequestResponseMocks({
    url: address.pathname,
    socket: new Socket(),
    headers: { ...Object.fromEntries(new Headers(options?.headers)), host: address.host },
    method: "GET",
    resWriter(chunk) {
      bytes.push(Buffer.from(chunk));
      // 内存数组没有排队写入。返回假值会让路由器一直等 drain。
      return true;
    },
  });
  try {
    await renderDocument(handler(req, res));
    assert(res.finished && bytes.length, "正式构建没有返回完整页面");
    return new Response(Buffer.concat(bytes), {
      status: res.statusCode,
      headers: responseHeaders(res),
    });
  } finally {
    req.socket.destroy();
  }
}

function serve(handler, origin, api) {
  const base = "/api/profiles/" + handle;
  return async (source, options) => {
    const target = new URL(source);
    assert.equal(target.origin, origin);
    if (target.pathname === "/p/" + handle) return render(handler, target, options);
    if ([base, base + "/page", media].includes(target.pathname))
      return loadFixture(api + target.pathname, {
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
    return staticFile(target.pathname);
  };
}

async function intercept(request, route) {
  const response = await request(route.request().url(), {
    headers: {
      "user-agent": route.request().headers()["user-agent"] ?? "Chrome",
    },
  });
  return route.fulfill({
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: Buffer.from(await response.arrayBuffer()),
  });
}

export async function release(origin, port) {
  const api = "http://127.0.0.1:" + port;
  assert.equal(process.env.API_ORIGIN, api, "请使用本机示例 API");
  assert.equal(process.env.SITE_ORIGIN, origin, "请使用本机的公开站地址");
  assert.equal(process.env.NODE_ENV, "production", "请在测试进程中指定正式构建");
  const app = require("next")({ dir: site, dev: false });
  try {
    await app.prepare();
    const request = serve(app.getRequestHandler(), origin, api);
    return {
      request,
      route: (route) =>
        route.request().method() === "GET" ? intercept(request, route) : route.abort(),
      close: () => app.close(),
    };
  } catch (error) {
    await app.close();
    throw error;
  }
}
