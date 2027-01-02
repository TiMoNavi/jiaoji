import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { attempt, exclusive, integer, readState, requireThat, writeState } from "./local.mjs";

const metricsPath = "/__jiaoji_ops/metrics";
export const address = (port) => "http://127.0.0.1:" + integer(port, 65535);

// 只保留一分钟的计数，不保存请求路径、正文、Cookie 或 IP。
function counters() {
  const samples = new Map();
  function recent() {
    const now = Math.floor(Date.now() / 1000);
    for (const time of samples.keys()) if (time <= now - 60) samples.delete(time);
    return now;
  }
  return {
    record(status) {
      const now = recent();
      const sample = samples.get(now) ?? { requests: 0, failed: 0 };
      sample.requests++;
      if (status >= 500) sample.failed++;
      samples.set(now, sample);
    },
    report() {
      recent();
      const result = { requests: 0, failed: 0 };
      for (const sample of samples.values()) {
        result.requests += sample.requests;
        result.failed += sample.failed;
      }
      return result;
    },
  };
}

function unavailable(response) {
  if (response.destroyed || response.writableEnded) return;
  if (response.headersSent) return response.destroy();
  response.writeHead(503, { "content-type": "text/plain;charset=utf-8" });
  response.end("服务暂时不可用，请稍后重试。");
}

function headers(original) {
  const result = { ...original };
  for (const name of [
    "connection",
    "keep-alive",
    "upgrade",
    "transfer-encoding",
    "proxy-authorization",
  ])
    delete result[name];
  return result;
}

function forward(incoming, response, target) {
  const upstream = request({
    hostname: "127.0.0.1",
    port: target.port,
    method: incoming.method,
    path: incoming.url,
    headers: headers(incoming.headers),
  });
  const timer = setTimeout(() => upstream.destroy(), 300_000);
  upstream.once("error", () => unavailable(response));
  upstream.once("close", () => clearTimeout(timer));
  upstream.once("response", (result) => {
    clearTimeout(timer);
    result.once("error", () => unavailable(response));
    response.writeHead(result.statusCode, {
      ...headers(result.headers),
      "x-jiaoji-release": target.version,
    });
    result.pipe(response);
  });
  response.once("close", () => upstream.destroy());
  incoming.once("error", () => upstream.destroy());
  incoming.pipe(upstream);
}

export function validRelease(value) {
  requireThat(
    typeof value?.version === "string" &&
      /^[a-z0-9][a-z0-9_.-]{0,63}$/i.test(value.version) &&
      Number.isInteger(value.port) &&
      value.port > 0 &&
      value.port <= 65535,
    "请核对版本名和本机端口。",
  );
  return { version: value.version, port: value.port };
}

export async function routes(home) {
  const saved = await readState(home, "routes.json");
  const parse = (item) => (item ? validRelease(item) : null);
  return { current: parse(saved?.current), previous: parse(saved?.previous) };
}

function createRouter(home, router) {
  const counts = counters();
  const hosts = ["127.0.0.1", "localhost"].map((host) => host + ":" + router.port);
  return createServer(async (incoming, response) => {
    if (!hosts.includes(incoming.headers.host) || !/^\/(?!\/)/.test(incoming.url)) {
      response.writeHead(400).end();
      return;
    }
    if (incoming.url === metricsPath) {
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify({ instance: router.instance, ...counts.report() }));
      return;
    }
    response.once("finish", () => counts.record(response.statusCode));
    try {
      const { current } = await routes(home);
      if (!current || current.port === router.port) return unavailable(response);
      forward(incoming, response, current);
    } catch {
      unavailable(response);
    }
  });
}

async function metrics({ port, instance }) {
  try {
    const result = await fetch(address(port) + metricsPath, {
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    if (!result.ok) return null;
    const reading = await result.json();
    if (
      reading.instance === instance &&
      Number.isInteger(reading.requests) &&
      Number.isInteger(reading.failed)
    )
      return { requests: reading.requests, failed: reading.failed };
  } catch {
    return null;
  }
  return null;
}

export async function activeRouter(home) {
  const router = await readState(home, "router.json");
  const readings = router && (await metrics(router));
  requireThat(readings, "本机入口未启动，请先运行 serve。");
  return { ...router, readings };
}

export async function probe(url, version) {
  try {
    const result = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5000) });
    await result.body?.cancel();
    return result.ok && (!version || result.headers.get("x-jiaoji-release") === version);
  } catch {
    return false;
  }
}

export async function serve(home, port) {
  const path = process.env.OPS_HEALTH_PATH ?? "/";
  requireThat(
    /^\/(?!\/)[a-z0-9_./-]*$/i.test(path) && path !== metricsPath,
    "请检查健康检查路径。",
  );
  const router = { port: integer(port, 65535), path, instance: randomUUID() };
  await exclusive(home, "switch", async () => {
    const old = await readState(home, "router.json");
    requireThat(!old || !(await metrics(old)), "本目录的入口已启动，请先核对旧进程。");
    const { current, previous } = await routes(home);
    requireThat(![current?.port, previous?.port].includes(router.port), "入口不能和版本共用端口。");
    const server = createRouter(home, router);
    try {
      server.listen(router.port, "127.0.0.1");
      await attempt("本机入口启动失败，请检查端口是否被占用。", () => once(server, "listening"));
      await writeState(home, "router.json", router);
    } catch (error) {
      server.close();
      throw error;
    }
    console.info(JSON.stringify({ listening: address(router.port), current }));
  });
}
