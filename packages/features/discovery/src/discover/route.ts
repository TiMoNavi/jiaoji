import { Uuid, type DiscoveryFeed } from "@jiaoji/schema";

export type Kind = DiscoveryFeed["items"][number]["kind"];
export interface Route {
  event: string;
  via: "team" | "discover" | "history";
  kind?: Kind;
  direction?: string;
  activity?: string;
  team?: string;
  gap?: number;
}
export const labels: Record<Kind, string> = {
  person: "人物",
  team: "队伍",
  project: "项目",
  session: "环节",
  task: "任务",
};
const fields = ["event", "via", "kind", "direction", "activity", "team", "gap"];
const uuid = (raw: string | null) => Uuid.safeParse(raw).data?.toLowerCase();

function teamRoute(query: URLSearchParams, event: string): Route | null {
  if (query.has("direction") || query.has("kind")) return null;
  const activity = uuid(query.get("activity")),
    team = uuid(query.get("team"));
  const gap = query.get("gap");
  if (gap !== null && !/^[0-7]$/.test(gap)) return null;
  if (!query.has("team") && !query.has("activity") && gap === null) return { event, via: "team" };
  if (!activity || !team) return null;
  return { event, via: "team", activity, team, gap: gap === null ? undefined : Number(gap) };
}

export function parseRoute(search: string): Route | null {
  const query = new URLSearchParams(search);
  if (fields.some((key) => query.getAll(key).length > 1)) return null;
  const event = uuid(query.get("event"));
  const via = query.get("via") ?? "discover";
  if (!event) return null;
  if (via === "team") return teamRoute(query, event);
  if (via !== "discover" && via !== "history") return null;
  if (via === "history" && query.has("direction")) return null;
  if (["activity", "team", "gap"].some((key) => query.has(key))) return null;
  const value = query.get("direction");
  const direction = value === "interest" ? value : uuid(value);
  if (value !== null && !direction) return null;
  const kind = query.get("kind");
  if (kind !== null && !Object.hasOwn(labels, kind)) return null;
  return { event, via, kind: kind === null ? undefined : (kind as Kind), direction };
}

function params(route: Route) {
  const query = new URLSearchParams({ event: route.event, via: route.via });
  if (route.via === "team") {
    if (route.activity && route.team) {
      query.set("activity", route.activity);
      query.set("team", route.team);
      if (route.gap !== undefined) query.set("gap", String(route.gap));
    }
  } else {
    if (route.direction) query.set("direction", route.direction);
    if (route.kind) query.set("kind", route.kind);
  }
  return query;
}
export const discoverLink = (route: Route) => "/discover?" + params(route);
export const profileLink = (route: Route) => "/chat?from=find&" + params(route);

export function searchPath(route: Route) {
  const root = "/match/events/" + route.event;
  if (route.via === "team") {
    if (!route.activity || !route.team) throw new Error("请先选择本人所在的队伍");
    return (
      root +
      "/teams/" +
      route.activity +
      "/" +
      route.team +
      "/people" +
      (route.gap === undefined ? "" : "?gap=" + route.gap)
    );
  }
  return (
    root +
    "/discover" +
    (route.direction ? "?direction=" + encodeURIComponent(route.direction) : "")
  );
}
