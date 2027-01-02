import type { DiscoveryQuery } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { Frame } from "./access";
import type { DiscoveryOptions } from "./options";
import type { Ranked } from "./ranking";

type Audience = Pick<DiscoveryQuery, "checked_in" | "unteamed">;

async function eligible(options: DiscoveryOptions, eventId: string, filters: Audience) {
  const scopes: ("checked_in" | "no_team")[] = [];
  if (filters.checked_in) scopes.push("checked_in");
  if (filters.unteamed) scopes.push("no_team");
  if (!scopes.length) return;
  const groups = await Promise.all(
    scopes.map(async (scope) => {
      const { activities } = options.sources;
      if (!activities.pool) throw new AppError("unavailable", "暂时无法筛选，请稍后重试");
      const { ids } = await activities.pool({ event_id: eventId, scope });
      if (!ids) {
        const area = scope === "checked_in" ? "签到" : "组队";
        throw new AppError("bad_request", `这场活动没开${area}，请取消对应筛选`);
      }
      return new Set(ids);
    }),
  );
  return (id: string) => groups.every((group) => group.has(id));
}

/** 只收窄已经获准的候选范围。先筛选再占用展示名额，避免不符合的人挤掉能推荐的人。 */
export async function filterFrame(options: DiscoveryOptions, frame: Frame, filters: Audience) {
  const allowed = await eligible(options, frame.event.id, filters);
  if (!allowed) return frame;
  const people = new Map([...frame.people].filter(([id]) => allowed(id)));
  return { ...frame, people };
}

export async function filterSelected(
  options: DiscoveryOptions,
  frame: Frame,
  filters: Audience,
  selected: Ranked[],
) {
  if (!selected.length) return [];
  const allowed = await eligible(options, frame.event.id, filters);
  return allowed ? selected.filter(({ userId }) => allowed(userId)) : selected;
}
