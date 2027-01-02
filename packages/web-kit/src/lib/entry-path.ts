import { Uuid } from "@jiaoji/schema";

function one(query: URLSearchParams, key: string) {
  const values = query.getAll(key);
  return values.length === 1 ? values[0] : undefined;
}

function pick(input: URLSearchParams, output: URLSearchParams, key: string, allow: RegExp) {
  const value = one(input, key);
  if (value && allow.test(value)) output.set(key, value);
}

function id(query: URLSearchParams, key: string) {
  return Uuid.safeParse(one(query, key)).data;
}

/** 恢复队伍和筛选只需要标识符。不会把本人输入的需要、缺口原文或任意回跳地址写进 URL。 */
function filters(input: URLSearchParams, output: URLSearchParams, via: string) {
  if (via === "team") {
    const activity = id(input, "activity");
    const team = id(input, "team");
    if (input.has("activity") || input.has("team")) {
      if (!activity || !team) return false;
      output.set("activity", activity);
      output.set("team", team);
      pick(input, output, "gap", /^[0-7]$/);
    }
  }
  if (via === "discover") {
    const direction = one(input, "direction");
    if (direction === "interest" || (direction && id(input, "direction")))
      output.set("direction", direction);
    pick(input, output, "kind", /^(person|team|project|session|task)$/);
  }
  return true;
}

function inbox(input: URLSearchParams) {
  const clean = new URLSearchParams();
  const event = id(input, "event_id");
  const grant = id(input, "grant_id");
  const target = id(input, "target_id");
  const source = id(input, "recommendation_id");
  if (event) {
    clean.set("event_id", event);
    if (grant) clean.set("grant_id", grant);
    else if (target) {
      clean.set("target_id", target);
      if (source) clean.set("recommendation_id", source);
    }
  }
  pick(input, clean, "tab", /^(incoming|outgoing|contacts)$/);
  return clean.size ? "/inbox?" + clean : "/inbox";
}

export function assistantEntry({ pathname, searchParams: input, hash }: URL) {
  if (pathname === "/inbox") return inbox(input);
  if (!["/chat", "/find", "/discover", "/me"].includes(pathname)) return;
  const event = id(input, "event");
  if (input.has("event") && !event) return "/events";
  const query = new URLSearchParams();
  const fromFind = pathname === "/chat" && one(input, "from") === "find";
  if (fromFind) query.set("from", "find");
  if (event) query.set("event", event);
  if (pathname === "/me") {
    const suffix = hash === "#contacts" ? "#contacts" : "";
    return (query.size ? "/me?" + query : "/me") + suffix;
  }
  if (pathname === "/chat" && !fromFind) pick(input, query, "step", /^review$/);
  if (pathname === "/find") pick(input, query, "mode", /^activity$/);
  if (pathname === "/discover" && !event) return "/events";
  if (event && (fromFind || pathname === "/discover")) {
    const via = one(input, "via");
    if (input.has("via") && (!via || !/^(team|discover|talk|history)$/.test(via))) return "/events";
    if (via) query.set("via", via);
    if (!filters(input, query, via ?? "discover")) return "/events";
  }
  return query.size ? pathname + "?" + query : pathname;
}
