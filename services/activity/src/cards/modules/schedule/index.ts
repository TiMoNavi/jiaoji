import type {
  ActivityHome,
  ActivityHomeModule,
  ActivityHomeSession,
  ActivitySessionCard,
  ActivityView,
} from "@jiaoji/schema";
import type { CardInput, CardSnapshot } from "../../snapshot";
import { publicText, sourceVersion } from "../../source";

import { base } from "../../progress";

type Schedule = Extract<ActivityView, { kind: "schedule" }>;
type Timed = { session: ActivityHomeSession; start: number; end: number; checked: number };

function rooms(view: Schedule, snapshot: CardSnapshot): Timed[] {
  const checked = new Map<string, number>();
  for (const item of snapshot.views.values()) {
    if (
      !("checked_in_at" in item.data) ||
      !("item_id" in item.config) ||
      item.links.sessions !== view.id ||
      !item.config.item_id ||
      !item.data.checked_in_at
    )
      continue;
    const id = item.config.item_id;
    checked.set(id, Math.max(checked.get(id) ?? 0, Date.parse(item.data.checked_in_at)));
  }
  return view.config.items
    .filter((item) => !snapshot.track || !item.track || item.track === snapshot.track)
    .map((item) => {
      const start = Date.parse(item.starts_at);
      const end = item.ends_at ? Date.parse(item.ends_at) : start + 3_600_000;
      const session = {
        activity_id: view.id,
        target_id: item.id,
        title: publicText(item.title),
        track: publicText(item.track),
        location: publicText(item.location),
        speaker: publicText(item.speaker),
        starts_at: item.starts_at,
        ends_at: item.ends_at,
        favorite: view.data.favorites.includes(item.id),
      };
      return { session, start, end, checked: checked.get(item.id) ?? 0 };
    });
}

const priority = (a: Timed, b: Timed) =>
  b.checked - a.checked ||
  Number(b.session.favorite) - Number(a.session.favorite) ||
  a.start - b.start ||
  a.session.target_id.localeCompare(b.session.target_id);

export function sessionCards(input: CardInput): ActivitySessionCard[] {
  const { snapshot, view } = input;
  if (view.kind !== "schedule" || snapshot.ended) return [];
  const now = snapshot.now.getTime();
  return rooms(view, snapshot)
    .filter((item) => item.end > now)
    .sort((a, b) => a.start - b.start || priority(a, b))
    .map(({ session, start }) => {
      const when = start <= now ? ("current" as const) : ("upcoming" as const);
      const fields = { ...session, kind: "session" as const, when };
      return {
        ...fields,
        actions: ["view", session.favorite ? "unfavorite" : "favorite"],
        source_version: sourceVersion(input, fields),
      };
    });
}

function upcoming(items: Timed[], current?: Timed) {
  const sameTrack = (item: Timed) =>
    Boolean(current && current.session.track === item.session.track);
  const track = current?.session.track;
  return items
    .filter((item) => !track || !item.session.track || sameTrack(item) || item.session.favorite)
    .sort(
      (a, b) => a.start - b.start || Number(sameTrack(b)) - Number(sameTrack(a)) || priority(a, b),
    )
    .slice(0, 2)
    .map((item) => item.session);
}

export function agenda(snapshot: CardSnapshot): ActivityHome["schedule"] {
  const time = snapshot.now.getTime();
  const all = [...snapshot.views.values()].flatMap((view) =>
    view.kind === "schedule" ? rooms(view, snapshot) : [],
  );
  const cutoff =
    snapshot.ended && snapshot.event.ends_at ? Date.parse(snapshot.event.ends_at) : time;
  const previous =
    all
      .filter((item) => (snapshot.ended ? item.start < cutoff : item.end <= time))
      .sort((a, b) => Math.min(b.end, cutoff) - Math.min(a.end, cutoff) || priority(a, b))[0]
      ?.session ?? null;
  if (snapshot.ended) return { current: null, next: null, upcoming: [], previous };
  const current = all.filter((item) => item.start <= time && time < item.end).sort(priority)[0];
  const next = upcoming(
    all.filter((item) => item.start > time),
    current,
  );
  return { current: current?.session ?? null, next: next[0] ?? null, upcoming: next, previous };
}

export function progressOf(view: ActivityView, snapshot: CardSnapshot): ActivityHomeModule {
  if (view.kind !== "schedule") throw new Error("入口与板块类型不一致");
  const { items } = view.config;
  // 环节开始前就能查阅和收藏。具体开场时间由当前和下一个环节提供。
  const status = snapshot.ended ? "readonly" : items.length ? "available" : "blocked";
  return {
    ...base(view, status, items.length ? ["view", "favorite"] : ["view"]),
    kind: view.kind,
    total: items.length,
    favorites: view.data.favorites.length,
    conflicts: view.data.conflicts?.length ?? 0,
  };
}

export default { progress: progressOf, agenda };
