import { api, ApiFailure } from "@jiaoji/api-client";
import {
  InviteCode,
  OwnNeeds,
  canUsePublishedProfile,
  type ActivityList,
  type MyEvents,
  type DiscoveryFeed,
} from "@jiaoji/schema";
import { activeEvents } from "@jiaoji/web-kit/lib/session";
import {
  availableTeams,
  chooseTeam,
  recruitingRoute,
  sourceSlot,
  type Home,
  type Team,
} from "./choices";
import { activeNeeds, needsPath } from "./needs";
import { searchPath, type Route } from "./route";
import { changed, validatedFeed } from "./requests";

export type Entry = { home: Home; back: string; route: Route };
export type Ready = Entry & {
  state: "ready";
  feed: DiscoveryFeed;
  returning?: boolean;
  reader?: string;
  batchKey?: object;
  deliveredAt?: number;
  needs?: OwnNeeds;
  team?: Team;
};
export type Page =
  | Ready
  | (Entry & { state: "locked" })
  | (Entry & { state: "choose"; teams: Team[] })
  | { state: "loading" }
  | { state: "error"; error: string; route?: Route; login?: boolean; back?: string };

const read = <T>(path: string, signal: AbortSignal) => api<T>(path, "GET", undefined, signal);

export async function currentHome(event: string, signal: AbortSignal) {
  const row = await read<Home>("/events/" + event + "/home", signal);
  if (
    row?.event_id !== event ||
    !row.recommend ||
    !row.profile ||
    !row.slots ||
    !row.phases ||
    !row.poster
  )
    throw changed();
  if (row.entrances?.people === false) throw new Error("本场未开放找人，请返回活动查看其他安排。");
  const locked =
    row.recommend.state === "locked" &&
    (row.profile.state === "draft" ||
      row.profile.state === "empty" ||
      (row.entrances?.profile === false && row.profile.state === "unavailable"));
  if (!locked && !admitted(row)) throw new Error("暂时无法核对你的画像，请稍后重试。");
  return row;
}
async function returnPath(event: string, signal: AbortSignal) {
  try {
    const list = await read<MyEvents>("/events", signal);
    const code = activeEvents(list).find((item) => item.id === event)?.code;
    return InviteCode.safeParse(code).success ? "/e/" + code : "/events";
  } catch {
    // 本场权限由主页和找人接口核对。没有邀请码仍能回到我的活动。
    return "/events";
  }
}

async function readNeeds(event: string, signal: AbortSignal) {
  try {
    const needs = OwnNeeds.safeParse(await read<unknown>(needsPath(event), signal));
    if (needs.success) return needs.data;
  } catch (error) {
    if (
      error instanceof ApiFailure &&
      ["unauthorized", "forbidden", "not_found"].includes(error.code)
    )
      throw error;
  }
  signal.throwIfAborted();
  return undefined;
}

export function admitted(home: Home) {
  return canUsePublishedProfile(home);
}

async function ready(
  entry: Entry,
  signal: AbortSignal,
  prior?: DiscoveryFeed,
  team?: Team,
): Promise<Ready> {
  const { home } = entry;
  const route = team ? { ...entry.route, activity: team.activity, team: team.team } : entry.route;
  const needs = await readNeeds(route.event, signal);
  if (route.direction && route.direction !== "interest") {
    const found = activeNeeds(needs?.items ?? []).some((row) => row.id === route.direction);
    if (!found)
      throw new Error(needs ? "这条需要已失效，请换个方向。" : "暂时无法核对本场需要，请重试。");
  }
  const feed = validatedFeed(home, prior ?? (await read<unknown>(searchPath(route), signal)));
  if (team && feed.items.some((item) => item.kind !== "person")) throw changed();
  if (feed.ended && needs) needs.writable = false;
  return { ...entry, state: "ready", route, feed, team, needs, returning: !!prior };
}

async function byTeam(entry: Entry, signal: AbortSignal, prior?: DiscoveryFeed): Promise<Page> {
  const { route, home } = entry;
  const open = sourceSlot(home, route.via, route.activity, true);
  if (home.ended || !open) return { ...entry, state: "choose", teams: [] };
  const list = await read<ActivityList>("/events/" + route.event + "/activities", signal);
  const teams = availableTeams(list, entry);
  const team = chooseTeam(route, teams);
  if (!team) return { ...entry, state: "choose", teams };
  return ready(entry, signal, prior, team);
}

export function failure(error: unknown, route: Route, back?: string): Page {
  const known = error instanceof ApiFailure;
  const login = known && error.code === "unauthorized";
  const text = error instanceof Error ? error.message : "暂时无法查看，请稍后重试。";
  return { state: "error", route, login, back, error: login ? "登录后可继续查看本场推荐。" : text };
}

export async function loadPage(
  route: Route,
  signal: AbortSignal,
  prior?: DiscoveryFeed,
): Promise<Page> {
  let back: string | undefined;
  try {
    const [home, href] = await Promise.all([
      currentHome(route.event, signal),
      returnPath(route.event, signal),
    ]);
    back = href;
    signal.throwIfAborted();
    const entry = { home, back, route };
    if (!admitted(home)) return { ...entry, state: "locked" };
    if (!home.ended && home.recommend.state === "history")
      throw new Error("本场已进入回顾，历史推荐将于活动结束后开放。");
    if (route.via === "history" && !home.ended)
      throw new Error("活动还没有结束，请回本场发现查看当前推荐。");
    if (recruitingRoute(route)) return await byTeam(entry, signal, prior);
    if (home.ended)
      entry.route = { ...route, direction: undefined, checkedIn: undefined, unteamed: undefined };
    return await ready(entry, signal, prior);
  } catch (error) {
    if (
      error instanceof ApiFailure &&
      error.code === "forbidden" &&
      error.message.includes("发布")
    ) {
      const home = await currentHome(route.event, signal).catch(() => undefined);
      if (home && !admitted(home)) return { state: "locked", home, back: back ?? "/events", route };
    }
    return failure(error, route, back);
  }
}
