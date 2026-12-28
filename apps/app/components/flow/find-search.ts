import { Uuid } from "@jiaoji/schema";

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

export function openingLine(again: boolean, activity = false) {
  if (!activity)
    return again ? "还想找谁？我接着帮你找。" : "你好，我是活动助手。说说你想认识什么样的人。";
  return again
    ? "还想找谁？我接着帮你找，也可以问我活动安排。"
    : "你好，我是活动助手。可以问我活动安排，或说说想认识什么样的人。";
}
