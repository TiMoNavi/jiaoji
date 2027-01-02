import type { ServiceHost } from "@jiaoji/schema";
import { createEntry } from "../src/app";

export const urls: Record<ServiceHost, string> = {
  identity: "http://identity",
  file: "http://file",
  event: "http://event",
  agent: "http://agent",
  match: "http://match",
  profile: "http://profile",
  contact: "http://contact",
};

export const site = "https://entry.example.invalid";
export const session = { cookie: "example=1", origin: site };

// 入口、来源检查和内部契约走正式实现。只替换网络，检查送达的进程、模块、方法及调用凭据。
export function stubEntry(answers: Record<string, unknown>) {
  const requests = new Map<string, unknown[]>();
  const fetch: typeof globalThis.fetch = async (url, init) => {
    const { hostname, pathname } = new URL(String(url));
    const key = pathname.slice("/internal/".length);
    const module = key.split("/")[0]!;
    const host = ["signup", "activity", "notify"].includes(module)
      ? "event"
      : module === "assistant"
        ? "agent"
        : module;
    if (
      !pathname.startsWith("/internal/") ||
      host !== hostname ||
      init?.method !== "POST" ||
      new Headers(init.headers).get("authorization") !== "Bearer api.fixture"
    )
      return new Response(null, { status: 401 });
    const input = JSON.parse(String(init.body));
    requests.set(key, [...(requests.get(key) ?? []), input]);
    if (!Object.hasOwn(answers, key)) return new Response(null, { status: 404 });
    const answer = answers[key];
    const result = typeof answer === "function" ? await answer(input) : answer;
    return result instanceof Response ? result : Response.json(result);
  };
  return {
    requests,
    app: createEntry({ urls, origin: site, fetch, token: "api.fixture" }),
  };
}
