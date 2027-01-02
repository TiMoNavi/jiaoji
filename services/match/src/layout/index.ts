import { DiscoveryActivityCard, type ActivityCard, type EventContext } from "@jiaoji/schema";
import { z } from "zod";
import { pageSize, slots } from "./slots";

export { DiscoveryActivityCard };
export type DiscoveryItem<T> = { kind: "person"; person: T } | DiscoveryActivityCard;

// 对外契约拒绝未知字段。这里按公开列投影，避免透出复验版本、作者编号等内部信息。
const [team, project, session, task] = DiscoveryActivityCard.options;
const projection = z.discriminatedUnion("kind", [
  z.object(team.shape),
  z.object({
    ...project.shape,
    placements: z.array(z.object(project.shape.placements.element.shape)),
  }),
  z.object(session.shape),
  z.object(task.shape),
]);

function visible(input: ActivityCard, review: boolean): DiscoveryActivityCard {
  const card = projection.parse(input);
  if (review && card.kind === "project") {
    card.gaps = [];
    card.actions = card.actions.filter((action) => action === "view");
  }
  return card;
}

function availableCards(cards: readonly ActivityCard[], limit: number, review: boolean) {
  const seen = new Set<string>();
  const ordered: ActivityCard[] = [];
  const buckets: Record<ActivityCard["kind"], ActivityCard[]> = {
    team: [],
    project: [],
    session: [],
    task: [],
  };
  for (const card of cards) {
    if (review && card.kind !== "project") continue;
    const bucket = buckets[card.kind];
    if (bucket.length === limit) continue;
    const key = [card.kind, card.activity_id, card.target_id].join("/").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    bucket.push(card);
    ordered.push(card);
  }
  return { ordered, buckets };
}

function reserve(event: EventContext, cards: readonly ActivityCard[], limit: number) {
  const review = event.current_phase === "after";
  const { ordered, buckets } = availableCards(cards, limit, review);
  let next: "session" | "task" = "session";
  const assigned = slots(event, limit).map((kind) => {
    if (kind === "person") return;
    if (kind !== "program") return buckets[kind].shift();
    const item = buckets[next].shift();
    next = next === "session" ? "task" : "session";
    return item ?? buckets[next].shift();
  });
  const reserved = new Set(assigned);
  const spare = ordered.filter((card) => !reserved.has(card));
  return { assigned, spare, review };
}

function uniquePeople<T extends { id: string }>(accepted: readonly T[], limit: number) {
  const seen = new Set<string>();
  const people: T[] = [];
  for (const person of accepted) {
    if (people.length === limit) break;
    const key = person.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    people.push(person);
  }
  return people;
}

/** 输入已由服务核对可见性。先按 people 领取人物，再把实际通过的结果交给 fill。 */
export function planDiscovery(
  event: EventContext,
  cards: readonly ActivityCard[],
  limit = pageSize,
) {
  const size = Number.isFinite(limit) ? Math.min(pageSize, Math.max(0, Math.floor(limit))) : 0;
  const { assigned, spare, review } = reserve(event, cards, size);
  const people = assigned.filter((card) => !card).length;
  return {
    people,
    fill<T extends { id: string }>(accepted: readonly T[]): DiscoveryItem<T>[] {
      const available = uniquePeople(accepted, people);
      const result: DiscoveryItem<T>[] = [];
      for (const card of assigned) {
        if (card) {
          result.push(visible(card, review));
        } else {
          const person = available.shift();
          if (person) result.push({ kind: "person", person });
        }
      }
      for (const card of spare) {
        if (result.length === size) break;
        result.push(visible(card, review));
      }
      return result;
    },
  };
}
