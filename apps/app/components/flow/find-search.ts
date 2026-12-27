import { matchCardText, Uuid, type PersonBrief } from "@jiaoji/schema";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";
import type { Entry } from "@/lib/agent";

export function findEntry(query: Pick<URLSearchParams, "getAll">) {
  const events = query.getAll("event");
  const via = query.getAll("via");
  const tokens = query.getAll("transfer");
  const discover =
    via.length === 1 &&
    via[0] === "discover" &&
    events.length === 1 &&
    Uuid.safeParse(events[0]).success &&
    !query.getAll("mode").length;
  const token = tokens[0];
  const transfer =
    discover && tokens.length === 1 && token && Uuid.safeParse(token).success ? token : null;
  return { discover, transfer };
}

export type FindReturn = { userId: string; eventId: string; transfer: string; back: string };
export function previousCards(
  saved: FindReturn | undefined,
  userId: string,
  eventId: string,
  transfer: string | null,
) {
  if (!saved || saved.userId !== userId || saved.eventId !== eventId || saved.transfer !== transfer)
    return;
  return saved.back;
}

export function openingLine(again: boolean) {
  return again
    ? "还想找谁？我接着帮你找。"
    : "你好，我帮你找人。想认识什么样的？说一句就行，我从全场找。";
}

/** 星球只接回最近一批仍可复看的卡，空批次不能回退到更早的人。 */
export function recentPeople(entries: readonly Entry[]): PersonBrief[] {
  for (let i = entries.length - 1; i >= 0; i--) {
    const item = entries[i];
    if (item?.kind !== "ui" || item.directive.tool !== "ui.show_people") continue;
    const people = new Map<string, PersonBrief>();
    for (const person of item.directive.args.people) {
      if (!Uuid.safeParse(person.recommendation_id).success || people.has(person.id)) continue;
      if (!matchCardText(person.name) || hideContacts(person.name) !== person.name) continue;
      people.set(person.id, person);
      if (people.size === 6) break;
    }
    return [...people.values()];
  }
  return [];
}
