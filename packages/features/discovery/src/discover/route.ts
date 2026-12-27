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
  checkedIn?: true;
  unteamed?: true;
}
export const labels: Record<Kind, string> = {
  person: "人物",
  team: "队伍",
  project: "项目",
  session: "环节",
  task: "任务",
};
const fields = [
  "event",
  "via",
  "kind",
  "direction",
  "activity",
  "team",
  "gap",
  "checked_in",
  "unteamed",
];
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
  const flags: Pick<Route, "checkedIn" | "unteamed"> = {};
  for (const key of ["checked_in", "unteamed"]) {
    if (query.has(key) && query.get(key) !== "1") return null;
  }
  if (query.has("checked_in")) flags.checkedIn = true;
  if (query.has("unteamed")) flags.unteamed = true;
  if (via === "team") {
    const selected = teamRoute(query, event);
    return selected ? { ...selected, ...flags } : null;
  }
  if (via !== "discover" && via !== "history") return null;
  if (via === "history" && (query.has("direction") || flags.checkedIn || flags.unteamed))
    return null;
  if (["activity", "team", "gap"].some((key) => query.has(key))) return null;
  const value = query.get("direction");
  const direction = value === "interest" ? value : uuid(value);
  if (value !== null && !direction) return null;
  const kind = query.get("kind");
  if (kind !== null && !Object.hasOwn(labels, kind)) return null;
  return { event, via, kind: kind === null ? undefined : (kind as Kind), direction, ...flags };
}

function filters(route: Route, query: URLSearchParams) {
  if (route.via !== "history") {
    if (route.checkedIn) query.set("checked_in", "1");
    if (route.unteamed) query.set("unteamed", "1");
  }
  return query;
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
  return filters(route, query);
}
export const discoverLink = (route: Route) => "/discover?" + params(route);
export const profileLink = (route: Route) => "/chat?from=find&" + params(route);

export function searchPath(route: Route) {
  const root = "/match/events/" + route.event;
  const query = new URLSearchParams();
  let path = root + "/discover";
  if (route.via === "team") {
    if (!route.activity || !route.team) throw new Error("请先选择本人所在的队伍");
    path = root + "/teams/" + route.activity + "/" + route.team + "/people";
    if (route.gap !== undefined) query.set("gap", String(route.gap));
  } else if (route.direction) query.set("direction", route.direction);
  const search = filters(route, query).toString();
  return path + (search ? "?" + search : "");
}
